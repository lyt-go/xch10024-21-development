/** 工作台的记录、分页结果与操作回执。 */

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  [field: string]: string | number | boolean
}

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  hold?: { action: string; source: string; match_field: string; source_status: string; message: string } | null
  metrics: string[]
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
}

export type ActionResult = {
  ok: boolean
  message: string
}

/** 定位候选查询条件：按点位身份（名称+坡向区域）与观测时段筛选已确认定位。 */
export type CandidateQuery = {
  pointName: string
  region: string
  window: string
  toleranceMeters: string
}

/** 定位候选视图：在 EntryRow 之上补充精度解析、可交付判定与回执发出状态。 */
export type CandidateView = {
  id: number
  locationNo: string
  pointName: string
  region: string
  window: string
  locatedAt: string
  coordinate: string
  accuracyText: string
  accuracyMeters: number | null
  status: string
  source: string
  withinTolerance: boolean
  /** 已发出：已被某份有效回执采用；可核对：已确认但尚未进入任何回执。 */
  deliveryState: '已发出' | '可继续核对'
  receiptNo?: string
  deliveryNo?: string
  row: EntryRow
}

/** 回执中快照的实际采用定位来源。 */
export type ReceiptSource = {
  locationId: number
  locationNo: string
  pointName: string
  region: string
  window: string
  locatedAt: string
  coordinate: string
  accuracyText: string
  accuracyMeters: number | null
  source: string
}

/** 同点位、同观测时段的其他定位（含超差记录与确认前补报）。 */
export type ReceiptRelatedLocation = {
  locationId: number
  locationNo: string
  accuracyText: string
  accuracyMeters: number | null
  role: 'adopted' | 'over-tolerance' | 'supplement' | 'same-window'
  note: string
}

/** 交付回执：一份交付记录至多对应一份有效回执。 */
export type DeliveryReceipt = {
  receiptNo: string
  deliveryId: number
  deliveryNo: string
  issuedAt: string
  receiver: string
  owner: string
  scope: string
  toleranceMeters: number | null
  adopted: ReceiptSource
  appliedSelection: ReceiptSource
  related: ReceiptRelatedLocation[]
  rationale: string
  visitConfirmed: boolean
  visitRecordId?: number
  visitNo?: string
  visitObserver?: string
  visitConfirmedAt?: string
}

export type ApplicationInput = {
  locationId: number
  receiver: string
  deliveredAt: string
  scope: string
  owner: string
  note: string
  toleranceMeters: string
}

export type SupplementLocationInput = {
  pointName: string
  region: string
  window: string
  locatedAt: string
  coordinate: string
  accuracy: string
  owner: string
  note: string
  relatedDeliveryId?: number
}

export type VisitReceiptInput = {
  receiptNo: string
  pointName: string
  region: string
  observer: string
  visitedAt: string
  targetVisitId?: number
}

export type VisitReceiptResult = ActionResult & {
  visitId?: number
  receipt?: DeliveryReceipt
  mismatch?: {
    receiptPoint: string
    receiptRegion: string
    receiptSourceNo: string
    receiptAccuracy: string
    targetPoint: string
    targetRegion: string
  }
}

export type RecheckCheck = {
  label: string
  expected: string
  actual: string
  ok: boolean
}

export type RecheckResult = {
  ref: string
  receipt?: DeliveryReceipt
  location?: EntryRow
  checks: RecheckCheck[]
  matched: boolean
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}
