import { MODULE_BY_KEY } from '@/data/modules'
import { allRows, listRows, resetRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow, ModuleMeta, OverviewResult, PageResult } from '@/data/types'
import { domainFor } from '@/domain'
import {
  buildReceiptRationale,
  buildRelatedLocations,
  buildReceiptSource,
  dateCodeFromWindow,
  formatNow,
  normPointName,
  normRegion,
  normText,
  parseAccuracyMeters,
  parseReceiptRow,
  receiptNoForDeliveryNo,
  receiptsFromRows,
  queryLocationCandidates as runCandidateQuery,
  regionCode,
  validateVisitByReceipt,
} from '@/domain/delivery'
import type {
  ApplicationInput,
  CandidateQuery,
  CandidateView,
  DeliveryReceipt,
  RecheckResult,
  SupplementLocationInput,
  VisitReceiptInput,
  VisitReceiptResult,
} from '@/data/types'

// 会写进数据的「往回走」动作：命中就把这条记录标成异常态，看板上能一眼看出来。
const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

export function moduleMeta(key: string): ModuleMeta {
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) {
    throw new Error(`没有登记名为 ${key} 的业务模块`)
  }
  return meta
}

export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) {
    return rows
  }
  return rows.filter((row) =>
    pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())),
  )
}

export function listEntries(key: string, filters: Record<string, string> = {}): PageResult {
  const matched = filterRows(listRows(key), filters)
  return { items: matched, total: matched.length, page: 1, size: matched.length }
}

export function createEntry(key: string, values: Record<string, string>): ActionResult {
  const meta = moduleMeta(key)
  const missing = domainFor(key).validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  const rows = listRows(key)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(meta.fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: meta.statuses[0],
    pending: true,
    abnormal: false,
  }
  saveRows(key, [...rows, entry])
  return { ok: true, message: `${meta.entity}已登记` }
}

export function runAction(key: string, id: number, action: string): ActionResult {
  const meta = moduleMeta(key)
  const target = domainFor(key).actionTarget(action)
  if (!target) {
    return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  }
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  }
  const hold = meta.hold
  if (hold && action === hold.action) {
    const link = rows[index][hold.match_field]
    if (!link || listRows(hold.source).some(row => row[hold.match_field] === link && row.status === hold.source_status)) {
      return { ok: false, message: hold.message }
    }
  }
  const lastStatus = meta.statuses[meta.statuses.length - 1]
  const updated: EntryRow = {
    ...rows[index],
    status: target,
    pending: target !== lastStatus && target !== '已确认',
    abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
  }
  const next = [...rows]
  next[index] = updated
  saveRows(key, next)
  return { ok: true, message: `${meta.entity}已${action}，当前状态「${target}」` }
}

export function resetModule(key: string): PageResult {
  resetRows(key)
  return listEntries(key)
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function exportEntries(
  key: string,
  filters: Record<string, string> = {},
): { filename: string; content: string } {
  const meta = moduleMeta(key)
  const header = ['id', ...meta.fields, 'status']
  const lines = [header.map(csvCell).join(',')]
  for (const row of filterRows(listRows(key), filters)) {
    lines.push([row.id, ...meta.fields.map((field) => row[field] ?? ''), row.status].map(csvCell).join(','))
  }
  return { filename: `${meta.key}.csv`, content: `\uFEFF${lines.join('\n')}` }
}

export function downloadEntries(key: string, filters: Record<string, string> = {}): void {
  const { filename, content } = exportEntries(key, filters)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function loadOverview(): OverviewResult {
  const rows = allRows()
  const modules = [...MODULE_BY_KEY.values()].map((meta) => {
    const entries = rows[meta.key] ?? []
    return {
      name: meta.name,
      created: entries.length,
      pending: entries.filter((row) => row.pending).length,
      abnormal: entries.filter((row) => row.abnormal).length,
    }
  })
  const cards = [
    { label: '业务模块', value: modules.length },
    { label: '登记总量', value: modules.reduce((sum, item) => sum + item.created, 0) },
    { label: '待处理', value: modules.reduce((sum, item) => sum + item.pending, 0) },
    { label: '异常量', value: modules.reduce((sum, item) => sum + item.abnormal, 0) },
  ]
  return { cards, modules }
}

/* ------------------------------------------------------------------ */
/* 交付凭据：定位候选查询、交付申请、回执出具（幂等）、补报定位、       */
/* 回执来源重查、凭回执确认到访。所有状态仍落盘到同一个 localStorage。    */
/* ------------------------------------------------------------------ */

function nextRowId(rows: EntryRow[]): number {
  return Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
}

/** 定位候选查询：按点位名称 / 区域（坡向）/ 观测时段筛选已确认定位，并标注回执发出状态。 */
export function queryLocationCandidates(query: CandidateQuery): CandidateView[] {
  const locationRows = listRows('location')
  const receipts = receiptsFromRows(listRows('exportlog'))
  return runCandidateQuery(locationRows, query, receipts)
}

export function listDeliveryReceipts(): DeliveryReceipt[] {
  return receiptsFromRows(listRows('exportlog'))
}

/** 按回执编号 / 交付登记编号 / 交付记录 id 查找回执及其所在交付行。 */
export function getDeliveryReceipt(ref: string): { row: EntryRow; receipt: DeliveryReceipt } | null {
  const key = ref.trim()
  if (!key) return null
  const rows = listRows('exportlog')
  const matchesReceiptNo = rows.find((row) => {
    const receipt = parseReceiptRow(row)
    return Boolean(receipt && receipt.receiptNo.toLowerCase() === key.toLowerCase())
  })
  if (matchesReceiptNo) {
    return { row: matchesReceiptNo, receipt: parseReceiptRow(matchesReceiptNo) as DeliveryReceipt }
  }
  const byDeliveryNo = rows.find((row) => String(row['登记编号'] ?? '').trim() === key)
  if (byDeliveryNo) {
    const receipt = parseReceiptRow(byDeliveryNo)
    if (receipt) return { row: byDeliveryNo, receipt }
  }
  const byId = rows.find((row) => String(row.id) === key)
  if (byId) {
    const receipt = parseReceiptRow(byId)
    if (receipt) return { row: byId, receipt }
  }
  return null
}

/** 提交交付申请：把选中的已确认定位作为凭据绑定到新的交付记录（待确认）。 */
export function submitDeliveryApplication(
  input: ApplicationInput,
): ActionResult & { deliveryId?: number; deliveryNo?: string } {
  const receiver = input.receiver?.trim() ?? ''
  const deliveredAt = input.deliveredAt?.trim() ?? ''
  const owner = input.owner?.trim() || '林岚'
  const note = input.note?.trim() ?? ''
  if (!receiver) return { ok: false, message: '请填写接收人员' }
  if (!deliveredAt) return { ok: false, message: '请填写交付时刻' }
  const tolerance = parseAccuracyMeters(input.toleranceMeters)
  if (tolerance === null || tolerance < 0) {
    return { ok: false, message: '请填写有效的可接受误差上限（米），例如 30' }
  }

  const locationRows = listRows('location')
  const location = locationRows.find((row) => Number(row.id) === Number(input.locationId))
  if (!location) return { ok: false, message: '所选定位候选不存在，请重新查询候选' }
  if (String(location.status) !== '已确认') {
    return { ok: false, message: '只能带入「已确认」的定位记录作为交付凭据' }
  }
  const source = buildReceiptSource(location)
  if (source.accuracyMeters === null) {
    return { ok: false, message: '所选定位缺少可解析的定位精度（误差米数）' }
  }
  if (source.accuracyMeters > tolerance) {
    return {
      ok: false,
      message: `所选定位误差 ${source.accuracyText}（${source.accuracyMeters}米）超过可接受误差上限 ${tolerance}米，不能提交交付申请`,
    }
  }

  const deliveryRows = listRows('exportlog')
  const receipts = receiptsFromRows(deliveryRows)
  const alreadyIssued = receipts.find(
    (receipt) =>
      receipt.adopted.locationId === source.locationId ||
      receipt.adopted.locationNo === source.locationNo,
  )
  if (alreadyIssued) {
    return {
      ok: false,
      message: `该定位已随回执 ${alreadyIssued.receiptNo} 发出，不能重复交付同一凭据；请选择其他仍可核对的候选（如同段 9 米补报定位）`,
    }
  }
  const pendingBound = deliveryRows.find((row) => {
    const raw = row['申请绑定']
    if (typeof raw !== 'string' || !raw) return false
    try {
      const binding = JSON.parse(raw) as { locationId?: number }
      return Number(binding.locationId) === source.locationId && String(row.status) !== '已撤回'
    } catch {
      return false
    }
  })
  if (pendingBound) {
    return {
      ok: false,
      message: `该定位已有待确认交付申请 ${String(pendingBound['登记编号'] ?? pendingBound.id)}，请勿重复提交`,
    }
  }

  const id = nextRowId(deliveryRows)
  const dateCode = dateCodeFromWindow(deliveredAt, dateCodeFromWindow(source.window))
  const deliveryNo = `EXPO-${dateCode}-${regionCode(source.region)}${String(id).padStart(2, '0')}`
  const scope =
    input.scope?.trim() ||
    `${source.region}·${source.pointName} ${source.window} 取证定位交付（来源 ${source.locationNo}，误差${source.accuracyText}）`

  const binding = {
    locationId: source.locationId,
    locationNo: source.locationNo,
    pointName: source.pointName,
    region: source.region,
    window: source.window,
    locatedAt: source.locatedAt,
    coordinate: source.coordinate,
    accuracyText: source.accuracyText,
    accuracyMeters: source.accuracyMeters,
    toleranceMeters: tolerance,
    boundAt: formatNow(),
  }
  const row: EntryRow = {
    id,
    status: '待确认',
    pending: true,
    abnormal: false,
    导出范围: scope,
    接收人员: receiver,
    交付时刻: deliveredAt,
    登记编号: deliveryNo,
    负责人: owner,
    生效版本: 'v1.0',
    附注: note,
    申请绑定: JSON.stringify(binding),
    回执编号: '',
    采用定位编号: '',
    采用点位: source.pointName,
    采用区域: source.region,
    观测时段: source.window,
    采用精度: source.accuracyText,
    可接受误差: `${tolerance}米`,
    到访确认状态: '待回执',
  }
  saveRows('exportlog', [...deliveryRows, row])
  return {
    ok: true,
    deliveryId: id,
    deliveryNo,
    message: `交付申请 ${deliveryNo} 已提交（待确认）：带入 ${source.region}·${source.pointName} 的定位 ${source.locationNo}（误差${source.accuracyText}，上限${tolerance}米）。确认返回后将出具回执。`,
  }
}

/**
 * 确认交付并出具回执。幂等：同一交付记录已有有效回执时直接返回原回执，
 * 不会生成第二份有效回执。
 */
export function confirmDeliveryReceipt(
  deliveryId: number,
): ActionResult & { receipt?: DeliveryReceipt } {
  const rows = listRows('exportlog')
  const index = rows.findIndex((row) => Number(row.id) === Number(deliveryId))
  if (index < 0) return { ok: false, message: `没有找到编号为 ${deliveryId} 的交付记录` }
  const row = rows[index]

  const existing = parseReceiptRow(row)
  if (existing) {
    return {
      ok: true,
      receipt: existing,
      message: `交付记录 ${existing.deliveryNo} 已有有效回执 ${existing.receiptNo}：同一交付记录只对应一份回执，不重复出具。`,
    }
  }

  const rawBinding = row['申请绑定']
  if (typeof rawBinding !== 'string' || !rawBinding) {
    return {
      ok: false,
      message: '该交付记录未绑定定位候选凭据，无法出具带来源的回执；请在交付记录页从定位候选查询中带入凭据并提交申请。',
    }
  }
  let binding: Record<string, unknown>
  try {
    binding = JSON.parse(rawBinding) as Record<string, unknown>
  } catch {
    return { ok: false, message: '交付申请绑定信息损坏，无法出具回执' }
  }

  const locationRows = listRows('location')
  const adoptedRow =
    locationRows.find((r) => Number(r.id) === Number(binding.locationId)) ??
    locationRows.find((r) => String(r['登记编号'] ?? '') === String(binding.locationNo ?? ''))
  if (!adoptedRow) {
    return { ok: false, message: `绑定的定位记录 ${String(binding.locationNo ?? binding.locationId)} 已不存在，无法重查来源` }
  }

  // 回执实际采用的来源以定位记录当前数据为准（重查可对上）；申请选择快照保留在 appliedSelection。
  const adopted = buildReceiptSource(adoptedRow)
  const tolerance =
    typeof binding.toleranceMeters === 'number'
      ? (binding.toleranceMeters as number)
      : parseAccuracyMeters(row['可接受误差'])
  const related = buildRelatedLocations(locationRows, adopted, tolerance)
  const deliveryNo = String(row['登记编号'] ?? `EXPO-${deliveryId}`)
  const receiptNo = receiptNoForDeliveryNo(deliveryNo)
  const appliedSelection = {
    locationId: adopted.locationId,
    locationNo: String(binding.locationNo ?? adopted.locationNo),
    pointName: String(binding.pointName ?? adopted.pointName),
    region: String(binding.region ?? adopted.region),
    window: String(binding.window ?? adopted.window),
    locatedAt: String(binding.locatedAt ?? adopted.locatedAt),
    coordinate: String(binding.coordinate ?? adopted.coordinate),
    accuracyText: String(binding.accuracyText ?? adopted.accuracyText),
    accuracyMeters:
      typeof binding.accuracyMeters === 'number'
        ? (binding.accuracyMeters as number)
        : adopted.accuracyMeters,
    source: adopted.source,
  }

  const receipt: DeliveryReceipt = {
    receiptNo,
    deliveryId: Number(row.id),
    deliveryNo,
    issuedAt: formatNow(),
    receiver: String(row['接收人员'] ?? '').trim(),
    owner: String(row['负责人'] ?? '').trim(),
    scope: String(row['导出范围'] ?? '').trim(),
    toleranceMeters: tolerance,
    adopted,
    appliedSelection,
    related,
    rationale: '',
    visitConfirmed: false,
  }
  receipt.rationale = buildReceiptRationale(receipt)

  const updated: EntryRow = {
    ...row,
    status: '已确认',
    pending: false,
    abnormal: false,
    回执编号: receipt.receiptNo,
    采用定位编号: adopted.locationNo,
    采用点位: adopted.pointName,
    采用区域: adopted.region,
    观测时段: adopted.window,
    采用精度: adopted.accuracyText,
    可接受误差: tolerance === null ? '' : `${tolerance}米`,
    到访确认状态: '未确认',
    回执快照: JSON.stringify(receipt),
  }
  const next = [...rows]
  next[index] = updated
  saveRows('exportlog', next)
  return {
    ok: true,
    receipt,
    message: `回执 ${receipt.receiptNo} 已出具：当次实际采用 ${adopted.locationNo}（${adopted.region}·${adopted.pointName}，误差${adopted.accuracyText}），来源、精度、点位均可在定位记录中重查对上。`,
  }
}

/** 补报一笔同点位、同观测时段的定位；补报即作为「已确认」取证位置入库。 */
export function supplementLocation(
  input: SupplementLocationInput,
): ActionResult & { locationId?: number; locationNo?: string } {
  const pointName = input.pointName?.trim() ?? ''
  const regionRaw = input.region?.trim() ?? ''
  const windowText = input.window?.trim() ?? ''
  const accuracyRaw = input.accuracy?.trim() ?? ''
  if (!pointName) return { ok: false, message: '请填写补报定位的点位名称' }
  if (!regionRaw) return { ok: false, message: '请填写补报定位的区域（坡向），如 南坡' }
  if (!windowText) return { ok: false, message: '请填写补报定位的观测时段' }
  const meters = parseAccuracyMeters(accuracyRaw)
  if (meters === null) return { ok: false, message: '请填写可解析的定位精度/误差，例如 9米 或 9' }
  const region = normRegion(regionRaw)

  const rows = listRows('location')
  const duplicate = rows.find((r) => {
    if (String(r.status) !== '已确认') return false
    if (normPointName(String(r['点位名称'] ?? '')) !== normPointName(pointName)) return false
    if (normRegion(String(r['区域名称'] ?? '')) !== region) return false
    if (normText(String(r['观测时段'] ?? '')) !== normText(windowText)) return false
    return parseAccuracyMeters(r['定位精度']) === meters
  })
  if (duplicate) {
    return {
      ok: true,
      locationId: Number(duplicate.id),
      locationNo: String(duplicate['登记编号'] ?? ''),
      message: `同点位、同观测时段且误差 ${meters}米 的补报定位已存在（${String(duplicate['登记编号'] ?? duplicate.id)}），不重复登记。`,
    }
  }

  const id = nextRowId(rows)
  const dateCode = dateCodeFromWindow(windowText)
  const meterCode = String(Math.round(meters)).padStart(2, '0')
  const baseNo = `LOCA-${dateCode}-${regionCode(region)}${meterCode}`
  let locationNo = baseNo
  let suffix = 2
  while (rows.some((r) => String(r['登记编号'] ?? '') === locationNo)) {
    locationNo = `${baseNo}-${suffix++}`
  }
  const accuracyText = /米|m/i.test(accuracyRaw) ? accuracyRaw : `${meters}米`
  const row: EntryRow = {
    id,
    status: '已确认',
    pending: false,
    abnormal: false,
    点位名称: pointName,
    区域名称: region,
    观测时段: windowText,
    定位时刻: input.locatedAt?.trim() || windowText,
    经纬坐标: input.coordinate?.trim() || '坐标待补',
    定位精度: accuracyText,
    登记编号: locationNo,
    负责人: input.owner?.trim() || '周岭',
    生效版本: 'v1.0',
    附注:
      `${input.note?.trim() ? `${input.note.trim()}；` : ''}交付确认返回前补报：与交付申请同点位、同观测时段，误差${meters}米，` +
      `作为补充取证留存；不替换申请时已锁定的定位来源，可在后续候选查询中继续核对。` +
      (input.relatedDeliveryId ? `（关联交付记录 id=${input.relatedDeliveryId}）` : ''),
    取证来源: '交付流程补报',
    补报标记: '交付确认前补报',
    关联交付id: input.relatedDeliveryId ?? '',
  }
  saveRows('location', [...rows, row])
  return {
    ok: true,
    locationId: id,
    locationNo,
    message: `补报定位 ${locationNo} 已登记并确认：${region}·${pointName}，${windowText}，误差${accuracyText}。`,
  }
}

/** 拿回执或定位编号回定位记录重查，逐项比对来源、精度、点位、区域、时段。 */
export function recheckLocationSource(ref: string): RecheckResult {
  const key = ref.trim()
  const receiptHit = key ? getDeliveryReceipt(key) : null
  const checks: RecheckResult['checks'] = []
  let receipt: DeliveryReceipt | undefined
  let location: EntryRow | undefined

  if (receiptHit) {
    receipt = receiptHit.receipt
    const locationRows = listRows('location')
    location =
      locationRows.find((r) => Number(r.id) === receipt?.adopted.locationId) ??
      locationRows.find((r) => String(r['登记编号'] ?? '') === receipt?.adopted.locationNo)
  } else if (key) {
    const locationRows = listRows('location')
    location =
      locationRows.find((r) => String(r['登记编号'] ?? '').trim() === key) ??
      locationRows.find((r) => String(r.id) === key)
  }

  if (receipt && location) {
    const live = buildReceiptSource(location)
    checks.push(
      { label: '定位来源编号', expected: receipt.adopted.locationNo, actual: live.locationNo, ok: live.locationNo === receipt.adopted.locationNo },
      { label: '来源记录 ID', expected: String(receipt.adopted.locationId), actual: String(location.id), ok: Number(location.id) === receipt.adopted.locationId },
      {
        label: '定位精度（误差）',
        expected: receipt.adopted.accuracyText,
        actual: live.accuracyText,
        ok: receipt.adopted.accuracyMeters !== null && live.accuracyMeters === receipt.adopted.accuracyMeters,
      },
      {
        label: '点位名称',
        expected: receipt.adopted.pointName,
        actual: live.pointName,
        ok: normPointName(live.pointName) === normPointName(receipt.adopted.pointName),
      },
      {
        label: '区域（坡向）',
        expected: receipt.adopted.region,
        actual: live.region,
        ok: normRegion(live.region) === normRegion(receipt.adopted.region),
      },
      {
        label: '观测时段',
        expected: receipt.adopted.window,
        actual: live.window,
        ok: normText(live.window) === normText(receipt.adopted.window),
      },
    )
  } else if (location) {
    const live = buildReceiptSource(location)
    checks.push(
      { label: '定位来源编号', expected: key, actual: live.locationNo, ok: live.locationNo === key || String(location.id) === key },
      { label: '点位名称', expected: '—', actual: live.pointName || '（未填写）', ok: Boolean(live.pointName) },
      { label: '区域（坡向）', expected: '—', actual: live.region || '（未填写）', ok: Boolean(live.region) },
      { label: '观测时段', expected: '—', actual: live.window || '（未填写）', ok: Boolean(live.window) },
      { label: '定位精度', expected: '—', actual: live.accuracyText || '（未填写）', ok: Boolean(live.accuracyText) },
    )
  }

  return {
    ref: key,
    receipt,
    location,
    checks,
    matched: checks.length > 0 && checks.every((check) => check.ok),
  }
}

/**
 * 接收人凭交付回执在到访页确认一次实际到达：
 * 采用回执里的点位与定位来源；回执点位身份与实际到访不一致（如同名北坡回执确认南坡）一律拒绝；
 * 同一份回执只能成功确认一次。
 */
export function confirmVisitByReceipt(input: VisitReceiptInput): VisitReceiptResult {
  const receiptNo = input.receiptNo?.trim() ?? ''
  if (!receiptNo) return { ok: false, message: '请输入交付回执编号' }
  const hit = getDeliveryReceipt(receiptNo)
  if (!hit) {
    return { ok: false, message: `找不到回执编号「${receiptNo}」，请核对回执上的编号（形如 HZ-20261120-S02）` }
  }
  const receipt = hit.receipt

  const visitRows = listRows('visit')
  let targetPoint = input.pointName?.trim() ?? ''
  let targetRegion = input.region?.trim() ?? ''
  let targetVisit: EntryRow | undefined
  if (input.targetVisitId) {
    targetVisit = visitRows.find((r) => Number(r.id) === Number(input.targetVisitId))
    if (targetVisit) {
      targetPoint = String(targetVisit['点位名称'] ?? targetPoint).trim()
      targetRegion = String(targetVisit['区域名称'] ?? targetRegion).trim()
    }
  }

  const verdict = validateVisitByReceipt(receipt, { pointName: targetPoint, region: targetRegion })
  if (!verdict.ok) {
    return {
      ok: false,
      receipt,
      message: verdict.reason ?? '到访确认被拒绝',
      mismatch: {
        receiptPoint: receipt.adopted.pointName,
        receiptRegion: receipt.adopted.region,
        receiptSourceNo: receipt.adopted.locationNo,
        receiptAccuracy: receipt.adopted.accuracyText,
        targetPoint,
        targetRegion: normRegion(targetRegion),
      },
    }
  }

  const observer = input.observer?.trim() || receipt.receiver || '接收人'
  const visitedAt = input.visitedAt?.trim() || formatNow()
  const commonFields: Record<string, string> = {
    到访时刻: visitedAt,
    观察人员: observer,
    点位名称: receipt.adopted.pointName,
    区域名称: receipt.adopted.region,
    回执编号: receipt.receiptNo,
    定位来源: receipt.adopted.locationNo,
    定位精度: receipt.adopted.accuracyText,
    负责人: observer,
    生效版本: 'v1.0',
  }

  let visitId: number
  let visitNo: string
  let nextVisitRows: EntryRow[]
  if (targetVisit) {
    visitId = Number(targetVisit.id)
    visitNo = String(targetVisit['登记编号'] ?? `VISI-${visitId}`)
    const index = visitRows.findIndex((r) => Number(r.id) === visitId)
    const updated: EntryRow = {
      ...targetVisit,
      ...commonFields,
      登记编号: visitNo,
      status: '已确认',
      pending: false,
      abnormal: false,
      附注: `${String(targetVisit['附注'] ?? '')}；凭回执 ${receipt.receiptNo} 确认实际到达，采用回执载明的点位 ${receipt.adopted.region}·${receipt.adopted.pointName} 与定位来源 ${receipt.adopted.locationNo}（误差${receipt.adopted.accuracyText}）。`,
    }
    nextVisitRows = [...visitRows]
    nextVisitRows[index] = updated
  } else {
    visitId = nextRowId(visitRows)
    visitNo = `VISI-${dateCodeFromWindow(receipt.adopted.window)}-R${regionCode(receipt.adopted.region)}${String(visitId).padStart(2, '0')}`
    const row: EntryRow = {
      id: visitId,
      status: '已确认',
      pending: false,
      abnormal: false,
      ...commonFields,
      登记编号: visitNo,
      附注: `凭交付回执 ${receipt.receiptNo} 确认一次实际到达；采用回执载明的点位与定位来源 ${receipt.adopted.locationNo}（误差${receipt.adopted.accuracyText}）。`,
    }
    nextVisitRows = [...visitRows, row]
  }
  saveRows('visit', nextVisitRows)

  // 回写回执的到访确认标记，保证一份回执只能确认一次。
  const updatedReceipt: DeliveryReceipt = {
    ...receipt,
    visitConfirmed: true,
    visitRecordId: visitId,
    visitNo,
    visitObserver: observer,
    visitConfirmedAt: formatNow(),
  }
  const deliveryRows = listRows('exportlog')
  const deliveryIndex = deliveryRows.findIndex((r) => Number(r.id) === receipt.deliveryId)
  if (deliveryIndex >= 0) {
    const updatedDelivery: EntryRow = {
      ...deliveryRows[deliveryIndex],
      回执快照: JSON.stringify(updatedReceipt),
      到访确认状态: '已确认',
      到访记录编号: visitNo,
    }
    const nextDelivery = [...deliveryRows]
    nextDelivery[deliveryIndex] = updatedDelivery
    saveRows('exportlog', nextDelivery)
  }

  return {
    ok: true,
    visitId,
    receipt: updatedReceipt,
    message: `到访已确认：采用回执 ${receipt.receiptNo} 里的点位 ${receipt.adopted.region}·${receipt.adopted.pointName} 与定位来源 ${receipt.adopted.locationNo}（误差${receipt.adopted.accuracyText}）；到访记录 ${visitNo} 已登记为「已确认」。`,
  }
}
