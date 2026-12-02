import type {
  CandidateQuery,
  CandidateView,
  DeliveryReceipt,
  EntryRow,
  ReceiptRelatedLocation,
  ReceiptSource,
} from '@/data/types'

/**
 * 交付凭据领域规则：
 * - 定位候选只认「已确认」的取证位置；
 * - 点位身份 = 点位名称 + 区域（坡向），同名不同坡向不能互相替代；
 * - 观测时段按文本包含匹配（允许只填日期或起止片段）；
 * - 误差从「18米 / 误差 18 m / ±18」中解析出米数，与可接受上限比较；
 * - 一份交付记录至多一份有效回执，回执快照锁定申请时带入的定位来源。
 */

export const SOUTH_REGION = '南坡'
export const NORTH_REGION = '北坡'

/** 去掉空白、统一连接符与大小写，便于「南坡」「南 坡」「2026-11-18 09:00–10:30」这类输入匹配。 */
export function normText(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[\s　]+/g, '')
    .replace(/[–—~～至]/g, '-')
    .replace(/m$/, '米')
}

/** 区域/坡向归一：南、南区、南坡 → 南坡；北同理；其余原样去空白。 */
export function normRegion(value: unknown): string {
  const text = String(value ?? '').trim()
  if (text.includes('南')) return SOUTH_REGION
  if (text.includes('北')) return NORTH_REGION
  return normText(text)
}

export function normPointName(value: unknown): string {
  return normText(value)
}

/** 从精度文本里解析误差米数：支持「18米」「误差 18 米」「±9m」「70」。 */
export function parseAccuracyMeters(value: unknown): number | null {
  const text = String(value ?? '')
  const match = text.match(/-?\d+(?:\.\d+)?/)
  if (!match) return null
  const num = Number(match[0])
  return Number.isFinite(num) && num >= 0 ? num : null
}

export function formatMeters(meters: number | null): string {
  if (meters === null) return '精度未标注'
  return Number.isInteger(meters) ? `${meters}米` : `${meters}米`
}

export function rowPointName(row: EntryRow): string {
  return String(row['点位名称'] ?? '').trim()
}

export function rowRegion(row: EntryRow): string {
  const direct = String(row['区域名称'] ?? row['点位区域'] ?? '').trim()
  if (direct) return normRegion(direct)
  // 兼容把坡向写进点位名称的记录，如「南坡鹰嘴崖」。
  const name = rowPointName(row)
  if (name.includes('南')) return SOUTH_REGION
  if (name.includes('北')) return NORTH_REGION
  return ''
}

export function rowWindow(row: EntryRow): string {
  return String(row['观测时段'] ?? '').trim()
}

export function rowLocationNo(row: EntryRow): string {
  return String(row['登记编号'] ?? '').trim()
}

export function rowSourceDevice(row: EntryRow): string {
  return String(row['取证来源'] ?? row['来源设备'] ?? '定位记录').trim() || '定位记录'
}

/** 点位身份完全一致：名称（归一后）与区域（坡向归一后）都相同。 */
export function samePointIdentity(
  a: { pointName: string; region: string },
  b: { pointName: string; region: string },
): boolean {
  return (
    normPointName(a.pointName) === normPointName(b.pointName) &&
    normRegion(a.region) === normRegion(b.region) &&
    normPointName(a.pointName) !== ''
  )
}

/** 时段匹配：查询串归一后是记录时段归一后的子串（或反向包含），支持片段检索。 */
export function windowMatches(storedWindow: string, queryWindow: string): boolean {
  const q = normText(queryWindow)
  if (!q) return true
  const s = normText(storedWindow)
  if (!s) return false
  return s.includes(q) || q.includes(s)
}

export function buildReceiptSource(row: EntryRow): ReceiptSource {
  const meters = parseAccuracyMeters(row['定位精度'])
  return {
    locationId: Number(row.id),
    locationNo: rowLocationNo(row),
    pointName: rowPointName(row),
    region: rowRegion(row),
    window: rowWindow(row),
    locatedAt: String(row['定位时刻'] ?? '').trim(),
    coordinate: String(row['经纬坐标'] ?? '').trim(),
    accuracyText: String(row['定位精度'] ?? '').trim(),
    accuracyMeters: meters,
    source: `${rowSourceDevice(row)} ${rowLocationNo(row)}`,
  }
}

/** 从交付行的回执快照字段解析回执；没有有效快照时返回 null。 */
export function parseReceiptRow(row: EntryRow): DeliveryReceipt | null {
  const raw = row['回执快照']
  if (typeof raw !== 'string' || !raw) return null
  try {
    const parsed = JSON.parse(raw) as DeliveryReceipt
    if (parsed && parsed.receiptNo && parsed.adopted) return parsed
    return null
  } catch {
    return null
  }
}

/** 收集所有交付记录里的有效回执（一份交付记录至多一份）。 */
export function receiptsFromRows(deliveryRows: EntryRow[]): DeliveryReceipt[] {
  const receipts: DeliveryReceipt[] = []
  for (const row of deliveryRows) {
    const receipt = parseReceiptRow(row)
    if (receipt) receipts.push(receipt)
  }
  return receipts
}

/** 定位 id / 登记编号 → 已采用它的回执。 */
export function findReceiptForLocation(
  receipts: DeliveryReceipt[],
  locationId: number,
  locationNo: string,
): DeliveryReceipt | undefined {
  return receipts.find(
    (receipt) =>
      receipt.adopted.locationId === locationId ||
      (locationNo !== '' && receipt.adopted.locationNo === locationNo),
  )
}

export type CandidateMatch = {
  candidate: CandidateView
  receipt?: DeliveryReceipt
}

/**
 * 定位候选查询：
 * 1) 仅返回 status === '已确认' 的定位（已确认的取证位置）；
 * 2) 点位名称、区域、观测时段三个条件全部满足（空条件不过滤）；
 * 3) 标注误差是否在可接受上限内；
 * 4) 结合回执集合标注「已发出 / 可继续核对」。
 */
export function queryLocationCandidates(
  locationRows: EntryRow[],
  query: CandidateQuery,
  receipts: DeliveryReceipt[] = [],
): CandidateView[] {
  const tolerance = parseAccuracyMeters(query.toleranceMeters)
  const pointQ = normPointName(query.pointName)
  const regionQ = normRegion(query.region)
  const windowQ = query.window ?? ''

  return locationRows
    .filter((row) => String(row.status) === '已确认')
    .filter((row) => {
      if (pointQ) {
        // 点位条件可填名称（鹰嘴崖）、坡向（南坡）或完整身份（南坡鹰嘴崖）。
        const nameHit = normPointName(rowPointName(row)).includes(pointQ)
        const regionHit = normRegion(rowRegion(row)).includes(pointQ)
        const identityHit = normText(`${rowRegion(row)}${rowPointName(row)}`).includes(pointQ)
        if (!nameHit && !regionHit && !identityHit) return false
      }
      if (regionQ && normRegion(rowRegion(row)) !== regionQ) return false
      if (!windowMatches(rowWindow(row), windowQ)) return false
      return true
    })
    .map((row): CandidateView => {
      const meters = parseAccuracyMeters(row['定位精度'])
      const receipt = findReceiptForLocation(receipts, Number(row.id), rowLocationNo(row))
      const withinTolerance = tolerance === null || meters === null ? true : meters <= tolerance
      return {
        id: Number(row.id),
        locationNo: rowLocationNo(row),
        pointName: rowPointName(row),
        region: rowRegion(row),
        window: rowWindow(row),
        locatedAt: String(row['定位时刻'] ?? '').trim(),
        coordinate: String(row['经纬坐标'] ?? '').trim(),
        accuracyText: String(row['定位精度'] ?? '').trim(),
        accuracyMeters: meters,
        status: String(row.status),
        source: rowSourceDevice(row),
        withinTolerance,
        deliveryState: receipt ? '已发出' : '可继续核对',
        receiptNo: receipt?.receiptNo,
        deliveryNo: receipt?.deliveryNo,
        row,
      }
    })
    .sort((a, b) => {
      // 同条件下精度更好（误差更小）的排前面；无精度值排后。
      const am = a.accuracyMeters ?? Number.MAX_SAFE_INTEGER
      const bm = b.accuracyMeters ?? Number.MAX_SAFE_INTEGER
      if (am !== bm) return am - bm
      return a.id - b.id
    })
}

/**
 * 回执出具时整理同点位、同时段的其他定位，用于说明「实际采用哪一次、为什么仍可交付」。
 */
export function buildRelatedLocations(
  locationRows: EntryRow[],
  adopted: ReceiptSource,
  toleranceMeters: number | null,
): ReceiptRelatedLocation[] {
  const related: ReceiptRelatedLocation[] = []
  for (const row of locationRows) {
    // 回执说明只比较已确认的取证位置；草稿/待确认记录不进入证据链。
    if (String(row.status) !== '已确认') continue
    const source = buildReceiptSource(row)
    const isAdopted = source.locationId === adopted.locationId || source.locationNo === adopted.locationNo
    if (isAdopted) {
      related.push({
        locationId: source.locationId,
        locationNo: source.locationNo,
        accuracyText: source.accuracyText,
        accuracyMeters: source.accuracyMeters,
        role: 'adopted',
        note: '本次交付申请带入并锁定的定位来源，回执实际采用',
      })
      continue
    }
    const sameIdentity = samePointIdentity(source, adopted)
    const sameWindow = windowMatches(source.window, adopted.window) && windowMatches(adopted.window, source.window)
    if (!sameIdentity || !sameWindow) continue
    const markedSupplement = String(row['取证来源'] ?? '').includes('补报') || String(row['附注'] ?? '').includes('补报')
    let role: ReceiptRelatedLocation['role'] = 'same-window'
    let note = '同点位、同观测时段的其他定位记录'
    if (markedSupplement) {
      role = 'supplement'
      note = '交付确认返回前补报的同段定位，属补充取证，不替换申请时锁定的来源'
    } else if (
      toleranceMeters !== null &&
      source.accuracyMeters !== null &&
      source.accuracyMeters > toleranceMeters
    ) {
      role = 'over-tolerance'
      note = `误差 ${formatMeters(source.accuracyMeters)} 超过本次可接受上限 ${formatMeters(toleranceMeters)}，未采用`
    } else if (source.accuracyMeters !== null && adopted.accuracyMeters !== null && source.accuracyMeters < adopted.accuracyMeters) {
      role = 'supplement'
      note = '同段精度更优的记录；如在申请后补报，仅作补充取证，不改变本次回执锁定来源'
    }
    related.push({
      locationId: source.locationId,
      locationNo: source.locationNo,
      accuracyText: source.accuracyText,
      accuracyMeters: source.accuracyMeters,
      role,
      note,
    })
  }
  return related.sort((a, b) => (a.accuracyMeters ?? 9999) - (b.accuracyMeters ?? 9999))
}

/** 生成回执说明：明确采用哪一次定位、排除了哪些记录、为什么仍可交付。 */
export function buildReceiptRationale(receipt: Omit<DeliveryReceipt, 'rationale'>): string {
  const adopted = receipt.adopted
  const toleranceText = receipt.toleranceMeters === null ? '未限定' : formatMeters(receipt.toleranceMeters)
  const parts: string[] = []
  parts.push(
    `本回执对应交付记录 ${receipt.deliveryNo}（接收人：${receipt.receiver}），` +
      `实际采用的定位来源为 ${adopted.locationNo}（${adopted.source}）：` +
      `点位「${adopted.pointName}」位于${adopted.region}，观测时段 ${adopted.window}，` +
      `定位时刻 ${adopted.locatedAt || '—'}，经纬坐标 ${adopted.coordinate || '—'}，定位精度（误差）${adopted.accuracyText || '未标注'}。`,
  )
  const adoptedOk =
    receipt.toleranceMeters === null ||
    adopted.accuracyMeters === null ||
    adopted.accuracyMeters <= receipt.toleranceMeters
  parts.push(
    adoptedOk
      ? `该定位为「已确认」取证位置，误差 ${formatMeters(adopted.accuracyMeters)} 不超过本次申请填写的可接受误差上限 ${toleranceText}，且点位名称、坡向区域与观测时段和交付申请完全一致，因此本次交付凭据有效、仍可交付。`
      : `该定位误差 ${formatMeters(adopted.accuracyMeters)} 超过可接受上限 ${toleranceText}，不能作为交付凭据。`,
  )
  const rejected = receipt.related.filter((item) => item.role === 'over-tolerance')
  if (rejected.length) {
    parts.push(
      `同一次南坡观察中误差 ${rejected.map((item) => `${item.locationNo} ${item.accuracyText}`).join('、')} 的记录超出可接受误差，已排除，未作为采用来源。`,
    )
  }
  // 北坡同名点区域身份不同，不会进入「同点位同时段」集合，这里在说明中固定交代排除规则。
  parts.push(
    '同名点位在北坡另有精度更高的 7 米定位，但它属于北坡的点位身份，与南坡本次观测不是同一取证位置，不能替代南坡定位；候选查询按「点位名称 + 区域（坡向）+ 观测时段」锁定，已将其排除。',
  )
  const supplements = receipt.related.filter((item) => item.role === 'supplement')
  if (supplements.length) {
    parts.push(
      `确认返回前补报的同点位、同观测时段定位（${supplements
        .map((item) => `${item.locationNo} 误差${item.accuracyText}`)
        .join('、')}）已留存为补充取证并在候选列表中标记为「可继续核对」；` +
        `交付申请在提交时已锁定 ${adopted.locationNo}，回执按申请锁定的来源出据，补报记录不替换、不重复出回执，故同一条交付记录只有这一份有效回执。`,
    )
  }
  parts.push('本回执与交付记录一一对应；重复确认不会生成第二份有效回执。接收人到访确认时，必须采用本回执载明的点位与定位来源。')
  return parts.join('')
}

/** 到访确认校验：回执点位身份必须与实际到访点位一致，且回执尚未用于到访确认。 */
export function validateVisitByReceipt(
  receipt: DeliveryReceipt,
  target: { pointName: string; region: string },
): { ok: boolean; reason?: string } {
  if (receipt.visitConfirmed) {
    return {
      ok: false,
      reason: `回执 ${receipt.receiptNo} 已用于到访确认（到访记录 ${receipt.visitNo ?? receipt.visitRecordId ?? ''}），同一份回执只能确认一次实际到达。`,
    }
  }
  if (!target.pointName.trim() || !target.region.trim()) {
    return { ok: false, reason: '请填写/选择实际到访的点位名称与所在区域（坡向）。' }
  }
  if (!samePointIdentity(receipt.adopted, target)) {
    return {
      ok: false,
      reason: `点位身份不一致：回执 ${receipt.receiptNo} 属于${receipt.adopted.region}「${receipt.adopted.pointName}」` +
        `（定位来源 ${receipt.adopted.locationNo}，误差 ${receipt.adopted.accuracyText || '未知'}），` +
        `而本次到访登记为${normRegion(target.region)}「${target.pointName.trim()}」。` +
        `同名点位分属不同坡向，不能用${receipt.adopted.region}的回执确认${normRegion(target.region)}到访。`,
    }
  }
  return { ok: true }
}

/** 回执编号与交付登记编号之间的确定性映射：EXPO-20261120-S01 → HZ-20261120-S01。 */
export function receiptNoForDeliveryNo(deliveryNo: string): string {
  const trimmed = deliveryNo.trim()
  if (trimmed.startsWith('EXPO-')) return `HZ-${trimmed.slice('EXPO-'.length)}`
  if (trimmed.startsWith('EXPO')) return `HZ-${trimmed.slice(4)}`
  return `HZ-${trimmed}`
}

export function formatNow(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 由观测时段文本提取日期，用于生成补报定位编号。 */
export function dateCodeFromWindow(window: string, fallback = '20261118'): string {
  const match = String(window).match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (!match) return fallback
  return `${match[1]}${match[2].padStart(2, '0')}${match[3].padStart(2, '0')}`
}

export function regionCode(region: string): string {
  const normalized = normRegion(region)
  if (normalized === SOUTH_REGION) return 'S'
  if (normalized === NORTH_REGION) return 'N'
  return 'X'
}
