<template>
  <section class="delivery-console" data-testid="delivery-console">
    <header class="console-head">
      <div>
        <h2>交付记录 · 凭据与回执</h2>
        <p class="console-desc">
          先按<strong>点位</strong>与<strong>观测时段</strong>查询已确认的定位候选，把满足可接受误差的取证位置带入交付申请；
          确认后出具交付回执，回执锁定实际采用的定位来源。一份交付记录只产生一份有效回执，回执可用于到访页确认到达。
        </p>
      </div>
      <button class="btn" type="button" data-testid="console-refresh" @click="reloadAll">刷新</button>
    </header>

    <div v-if="notice" class="notice" :class="notice.ok ? 'ok' : 'error'" data-testid="delivery-notice" role="status">
      {{ notice.text }}
      <button class="notice-close" type="button" aria-label="关闭提示" @click="notice = null">×</button>
    </div>

    <div class="stat-row">
      <article class="stat-card"><span class="stat-label">当前候选</span><strong class="stat-value" data-testid="stat-candidates">{{ candidates.length }}</strong></article>
      <article class="stat-card"><span class="stat-label">已发出回执候选</span><strong class="stat-value" data-testid="stat-sent">{{ sentCount }}</strong></article>
      <article class="stat-card"><span class="stat-label">仍可核对候选</span><strong class="stat-value" data-testid="stat-available">{{ availableCount }}</strong></article>
      <article class="stat-card"><span class="stat-label">交付记录</span><strong class="stat-value" data-testid="stat-deliveries">{{ deliveries.length }}</strong></article>
    </div>

    <!-- ① 定位候选查询 -->
    <section class="panel" data-testid="candidate-query">
      <div class="panel-title-row">
        <h3>① 定位候选查询（已确认取证位置）</h3>
        <button class="btn ghost" type="button" data-testid="candidate-supplement-open" @click="openSupplementFromQuery">
          补报同段定位
        </button>
      </div>
      <form class="query-bar" @submit.prevent="searchCandidates">
        <label class="q-field">
          <span>点位名称</span>
          <input v-model="query.pointName" data-testid="candidate-input-point" placeholder="如 鹰嘴崖" autocomplete="off" />
        </label>
        <label class="q-field">
          <span>区域 / 坡向</span>
          <input v-model="query.region" data-testid="candidate-input-region" placeholder="如 南坡 / 北坡" autocomplete="off" />
        </label>
        <label class="q-field grow">
          <span>观测时段</span>
          <input v-model="query.window" data-testid="candidate-input-window" placeholder="如 2026-11-18 09:00–10:30" autocomplete="off" />
        </label>
        <label class="q-field narrow">
          <span>可接受误差（米）</span>
          <input v-model="query.toleranceMeters" data-testid="candidate-input-tolerance" inputmode="numeric" placeholder="30" />
        </label>
        <div class="q-actions">
          <button class="btn primary" type="submit" data-testid="candidate-search">查询候选</button>
          <button class="btn" type="button" data-testid="candidate-reset" @click="resetQuery">重置</button>
        </div>
      </form>
      <p class="rule-hint">
        匹配规则：仅列出「已确认」定位；点位按名称＋坡向身份匹配——北坡同名点（误差 7 米）不能替代南坡；
        误差超过可接受上限的记录（如南坡 70 米）不可带入；已随回执发出的候选会标记「已发出」，其余标记「可继续核对」。
      </p>

      <div class="table-scroll">
        <table class="data-table candidate-table">
          <thead>
            <tr>
              <th>选用</th>
              <th>定位编号 / 来源</th>
              <th>点位（名称 · 区域）</th>
              <th>观测时段 / 定位时刻</th>
              <th>经纬坐标</th>
              <th>定位精度</th>
              <th>精度判定</th>
              <th>交付状态</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="candidate in candidates"
              :key="candidate.id"
              :data-testid="`candidate-row-${candidate.id}`"
              :data-location-no="candidate.locationNo"
              :data-point="candidate.pointName"
              :data-region="candidate.region"
              :data-accuracy="candidate.accuracyMeters ?? ''"
              :data-delivery-state="candidate.deliveryState"
            >
              <td>
                <button
                  class="btn primary small"
                  type="button"
                  :data-testid="`candidate-pick-${candidate.id}`"
                  :disabled="!candidate.withinTolerance || candidate.deliveryState === '已发出'"
                  @click="pickCandidate(candidate)"
                >
                  带入交付申请
                </button>
              </td>
              <td>
                <strong class="mono">{{ candidate.locationNo }}</strong>
                <span class="cell-sub">{{ candidate.source }}</span>
              </td>
              <td>
                <strong>{{ candidate.pointName || '—' }}</strong>
                <span class="slope-tag" :class="candidate.region === '南坡' ? 'south' : candidate.region === '北坡' ? 'north' : ''">
                  {{ candidate.region || '区域未填' }}
                </span>
                <span v-if="isSameNameCrossSlope(candidate)" class="warn-tag">同名异点</span>
              </td>
              <td>
                <span>{{ candidate.window || '—' }}</span>
                <span class="cell-sub">{{ candidate.locatedAt || '—' }}</span>
              </td>
              <td class="mono small-text">{{ candidate.coordinate || '—' }}</td>
              <td><strong>误差 {{ candidate.accuracyMeters ?? '?' }} 米</strong><span class="cell-sub">原值 {{ candidate.accuracyText || '—' }}</span></td>
              <td>
                <span class="badge" :class="candidate.withinTolerance ? 'ok' : 'bad'">
                  {{ candidate.withinTolerance ? `满足 ≤ ${query.toleranceMeters || '—'}米` : `超差（>${query.toleranceMeters || '—'}米）` }}
                </span>
              </td>
              <td>
                <span class="badge" :class="candidate.deliveryState === '已发出' ? 'sent' : 'available'">
                  {{ candidate.deliveryState }}
                </span>
                <span v-if="candidate.receiptNo" class="cell-sub mono">{{ candidate.receiptNo }}</span>
              </td>
            </tr>
            <tr v-if="!candidates.length">
              <td colspan="8" class="empty-state">
                没有符合「点位＋观测时段」的已确认定位。可放宽条件，或使用「补报同段定位」登记一笔新的已确认定位。
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- ② 交付记录与回执 -->
    <section class="panel" data-testid="delivery-list">
      <div class="panel-title-row">
        <h3>② 交付申请与回执</h3>
        <span class="panel-hint">提交申请后状态为「待确认」；点击「确认交付并出具回执」生成回执，重复确认只返回原回执。</span>
      </div>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>交付登记编号</th>
              <th>导出范围</th>
              <th>接收人 / 交付时刻</th>
              <th>状态</th>
              <th>回执与实际采用来源</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in deliveries"
              :key="String(row.id)"
              :data-testid="`delivery-row-${row.id}`"
              :data-status="String(row.status)"
              :data-receipt-no="String(row['回执编号'] ?? '')"
            >
              <td><strong class="mono">{{ row['登记编号'] ?? row.id }}</strong></td>
              <td class="scope-cell">{{ row['导出范围'] ?? '—' }}</td>
              <td>
                <span>{{ row['接收人员'] ?? '—' }}</span>
                <span class="cell-sub">{{ row['交付时刻'] ?? '—' }}</span>
              </td>
              <td><span class="status-pill" :class="statusClass(String(row.status))">{{ row.status }}</span></td>
              <td>
                <template v-if="row['回执编号']">
                  <strong class="mono receipt-no-text" data-testid="delivery-receipt-no">{{ row['回执编号'] }}</strong>
                  <span class="cell-sub">
                    采用 {{ row['采用定位编号'] }} · {{ row['采用区域'] }}·{{ row['采用点位'] }} · 误差{{ row['采用精度'] }}
                  </span>
                  <span class="cell-sub">到访确认：{{ row['到访确认状态'] ?? '未确认' }}</span>
                </template>
                <span v-else class="muted">待确认返回后出具回执（绑定 {{ row['采用定位编号'] || '候选' }}）</span>
              </td>
              <td class="row-actions">
                <button
                  v-if="String(row.status) === '待确认' || (String(row.status) === '已确认' && Boolean(row['回执编号']))"
                  class="btn primary small"
                  type="button"
                  :data-testid="`action-${row.id}-确认交付`"
                  @click="confirmDelivery(row)"
                >
                  {{ String(row.status) === '待确认' ? '确认交付并出回执' : '再次确认（同一回执）' }}
                </button>
                <button
                  v-if="String(row.status) === '待确认'"
                  class="btn small"
                  type="button"
                  :data-testid="`delivery-supplement-${row.id}`"
                  @click="openSupplementForDelivery(row)"
                >
                  补报同段定位
                </button>
                <button
                  v-if="row['回执编号']"
                  class="link-btn"
                  type="button"
                  :data-testid="`delivery-receipt-${row.id}`"
                  @click="viewReceipt(row)"
                >
                  查看回执
                </button>
                <button
                  v-if="row['回执编号']"
                  class="link-btn"
                  type="button"
                  :data-testid="`delivery-recheck-${row.id}`"
                  @click="recheckFromDelivery(row)"
                >
                  重查定位来源
                </button>
                <button
                  v-if="String(row.status) !== '已撤回' && String(row.status) !== '已确认'"
                  class="link-btn danger"
                  type="button"
                  :data-testid="`delivery-withdraw-${row.id}`"
                  @click="withdrawDelivery(row)"
                >
                  撤回记录
                </button>
              </td>
            </tr>
            <tr v-if="!deliveries.length">
              <td colspan="6" class="empty-state">暂无交付记录，请先在上方查询定位候选并「带入交付申请」。</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 交付申请弹窗 -->
    <div v-if="applyCandidate" class="modal-backdrop" data-testid="delivery-apply-modal">
      <form class="modal wide" @submit.prevent="submitApply">
        <h3>提交交付申请 · 带入定位凭据</h3>
        <div class="bound-card" data-testid="apply-bound">
          <h4>本次带入的定位候选（申请时锁定）</h4>
          <dl>
            <dt>定位编号</dt><dd class="mono" data-testid="apply-bound-source">{{ applyCandidate.locationNo }}</dd>
            <dt>点位身份</dt><dd>{{ applyCandidate.region }}·{{ applyCandidate.pointName }}</dd>
            <dt>观测时段</dt><dd>{{ applyCandidate.window }}（定位时刻 {{ applyCandidate.locatedAt || '—' }}）</dd>
            <dt>坐标</dt><dd class="mono">{{ applyCandidate.coordinate || '—' }}</dd>
            <dt>定位精度</dt><dd><strong>误差 {{ applyCandidate.accuracyMeters }} 米</strong>（原值 {{ applyCandidate.accuracyText }}）</dd>
            <dt>来源 / 状态</dt><dd>{{ applyCandidate.source }} · {{ applyCandidate.status }}</dd>
          </dl>
        </div>
        <div v-if="applyError" class="form-error" data-testid="apply-error">{{ applyError }}</div>
        <div class="form-grid">
          <label class="create-field full">
            <span>导出范围</span>
            <input v-model="applyForm.scope" data-testid="apply-scope" />
          </label>
          <label class="create-field">
            <span>接收人员 *</span>
            <input v-model="applyForm.receiver" data-testid="apply-receiver" placeholder="接收人姓名" />
          </label>
          <label class="create-field">
            <span>交付时刻 *</span>
            <input v-model="applyForm.deliveredAt" data-testid="apply-delivered-at" placeholder="2026-11-20 15:30" />
          </label>
          <label class="create-field">
            <span>可接受误差上限（米）*</span>
            <input v-model="applyForm.toleranceMeters" data-testid="apply-tolerance" inputmode="numeric" />
          </label>
          <label class="create-field">
            <span>负责人</span>
            <input v-model="applyForm.owner" data-testid="apply-owner" />
          </label>
          <label class="create-field full">
            <span>附注</span>
            <input v-model="applyForm.note" data-testid="apply-note" placeholder="可选" />
          </label>
        </div>
        <div class="modal-actions">
          <button class="btn" type="button" data-testid="apply-cancel" @click="closeApply">取消</button>
          <button class="btn primary" type="submit" data-testid="apply-submit" :disabled="submitting">
            {{ submitting ? '提交中…' : '提交交付申请' }}
          </button>
        </div>
      </form>
    </div>

    <!-- 补报定位弹窗 -->
    <div v-if="supplementOpen" class="modal-backdrop" data-testid="supplement-modal">
      <form class="modal" @submit.prevent="submitSupplement">
        <h3>补报同点位、同观测时段定位</h3>
        <p class="modal-hint">确认尚未返回时补报的定位将直接登记为「已确认」取证位置，可在候选查询中继续核对；不会替换申请已锁定的来源。</p>
        <div v-if="supplementError" class="form-error" data-testid="supplement-error">{{ supplementError }}</div>
        <div class="form-grid">
          <label class="create-field">
            <span>点位名称 *</span>
            <input v-model="supplementForm.pointName" data-testid="supplement-point" />
          </label>
          <label class="create-field">
            <span>区域 / 坡向 *</span>
            <input v-model="supplementForm.region" data-testid="supplement-region" />
          </label>
          <label class="create-field full">
            <span>观测时段 *</span>
            <input v-model="supplementForm.window" data-testid="supplement-window" />
          </label>
          <label class="create-field">
            <span>定位时刻</span>
            <input v-model="supplementForm.locatedAt" data-testid="supplement-at" />
          </label>
          <label class="create-field">
            <span>经纬坐标</span>
            <input v-model="supplementForm.coordinate" data-testid="supplement-coordinate" />
          </label>
          <label class="create-field">
            <span>定位精度 / 误差 *</span>
            <input v-model="supplementForm.accuracy" data-testid="supplement-accuracy" placeholder="例如 9米" />
          </label>
          <label class="create-field">
            <span>负责人</span>
            <input v-model="supplementForm.owner" data-testid="supplement-owner" />
          </label>
          <label class="create-field full">
            <span>附注</span>
            <input v-model="supplementForm.note" data-testid="supplement-note" />
          </label>
        </div>
        <div class="modal-actions">
          <button class="btn" type="button" data-testid="supplement-cancel" @click="supplementOpen = false">取消</button>
          <button class="btn primary" type="submit" data-testid="supplement-submit" :disabled="submitting">
            {{ submitting ? '登记中…' : '登记补报定位' }}
          </button>
        </div>
      </form>
    </div>

    <!-- 回执弹窗 -->
    <div v-if="receiptView" class="modal-backdrop" data-testid="receipt-dialog" @click.self="closeReceipt">
      <div class="modal wide receipt-modal" role="dialog" aria-label="交付回执">
        <div class="receipt-head">
          <div>
            <h3>交付回执</h3>
            <p class="mono receipt-no" data-testid="receipt-no">{{ receiptView.receiptNo }}</p>
          </div>
          <button class="icon-close" type="button" data-testid="receipt-close" aria-label="关闭回执" @click="closeReceipt">×</button>
        </div>

        <div class="receipt-grid">
          <div class="receipt-field"><span>交付记录</span><strong class="mono">{{ receiptView.deliveryNo }}</strong></div>
          <div class="receipt-field"><span>出具时刻</span><strong>{{ receiptView.issuedAt }}</strong></div>
          <div class="receipt-field"><span>接收人员</span><strong>{{ receiptView.receiver }}</strong></div>
          <div class="receipt-field"><span>负责人</span><strong>{{ receiptView.owner }}</strong></div>
          <div class="receipt-field"><span>可接受误差上限</span><strong>{{ receiptView.toleranceMeters === null ? '未限定' : `${receiptView.toleranceMeters} 米` }}</strong></div>
          <div class="receipt-field"><span>到访确认状态</span><strong>{{ receiptView.visitConfirmed ? `已确认（${receiptView.visitNo}）` : '未确认' }}</strong></div>
        </div>

        <div class="adopted-card" data-testid="receipt-adopted">
          <h4>当次实际采用的定位</h4>
          <dl>
            <dt>定位来源</dt><dd><strong class="mono" data-testid="receipt-adopted-source">{{ receiptView.adopted.locationNo }}</strong>（{{ receiptView.adopted.source }}）</dd>
            <dt>点位 / 区域</dt><dd data-testid="receipt-point">{{ receiptView.adopted.region }}·{{ receiptView.adopted.pointName }}</dd>
            <dt>观测时段</dt><dd data-testid="receipt-window">{{ receiptView.adopted.window }}</dd>
            <dt>定位时刻</dt><dd>{{ receiptView.adopted.locatedAt || '—' }}</dd>
            <dt>经纬坐标</dt><dd class="mono">{{ receiptView.adopted.coordinate || '—' }}</dd>
            <dt>定位精度</dt><dd data-testid="receipt-accuracy"><strong>误差 {{ receiptView.adopted.accuracyMeters ?? '?' }} 米</strong>（记录原值：{{ receiptView.adopted.accuracyText || '—' }}）</dd>
          </dl>
        </div>

        <div v-if="receiptView.related.length" class="related-box" data-testid="receipt-related">
          <h4>同点位、同观测时段的其他定位（判定留痕）</h4>
          <table class="check-table">
            <thead>
              <tr><th>定位编号</th><th>误差</th><th>角色</th><th>说明</th></tr>
            </thead>
            <tbody>
              <tr v-for="item in receiptView.related" :key="item.locationId">
                <td class="mono">{{ item.locationNo }}</td>
                <td>{{ item.accuracyText || '—' }}</td>
                <td><span class="badge" :class="roleBadgeClass(item.role)">{{ roleLabel(item.role) }}</span></td>
                <td>{{ item.note }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="rationale-box" data-testid="receipt-rationale">
          <h4>采用与可交付说明</h4>
          <p>{{ receiptView.rationale }}</p>
        </div>

        <div class="modal-actions">
          <button class="btn" type="button" data-testid="receipt-recheck-btn" @click="goRecheck">拿回执去定位记录重查</button>
          <button class="btn primary" type="button" data-testid="receipt-done" @click="closeReceipt">完成</button>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import {
  confirmDeliveryReceipt,
  listEntries,
  queryLocationCandidates,
  runAction as applyGenericAction,
  submitDeliveryApplication,
  supplementLocation,
} from '@/api/local-service'
import { parseReceiptRow } from '@/domain/delivery'
import type { CandidateView, DeliveryReceipt, EntryRow } from '@/data/types'

const router = useRouter()

const DEFAULT_QUERY = {
  pointName: '鹰嘴崖',
  region: '南坡',
  window: '2026-11-18 09:00–10:30',
  toleranceMeters: '30',
}

const query = ref({ ...DEFAULT_QUERY })
const candidates = ref<CandidateView[]>([])
const deliveries = ref<EntryRow[]>([])
const notice = ref<{ ok: boolean; text: string } | null>(null)
const submitting = ref(false)

const applyCandidate = ref<CandidateView | null>(null)
const applyError = ref('')
const applyForm = ref({ scope: '', receiver: '陈砚', deliveredAt: '2026-11-20 15:30', toleranceMeters: '30', owner: '林岚', note: '' })

const supplementOpen = ref(false)
const supplementError = ref('')
const supplementContextDeliveryId = ref<number | undefined>(undefined)
const supplementForm = ref({
  pointName: '',
  region: '南坡',
  window: '',
  locatedAt: '2026-11-18 10:12',
  coordinate: 'N29.87715° E102.12428°',
  accuracy: '',
  owner: '周岭',
  note: '',
})

const receiptView = ref<DeliveryReceipt | null>(null)

const sentCount = computed(() => candidates.value.filter((item) => item.deliveryState === '已发出').length)
const availableCount = computed(() => candidates.value.filter((item) => item.deliveryState === '可继续核对').length)

/** 当前结果中同名点位跨坡向出现时，给这些行打「同名异点」提示。 */
const crossSlopeNames = computed(() => {
  const regionsByName = new Map<string, Set<string>>()
  for (const candidate of candidates.value) {
    if (!candidate.pointName) continue
    if (!regionsByName.has(candidate.pointName)) regionsByName.set(candidate.pointName, new Set<string>())
    regionsByName.get(candidate.pointName)?.add(candidate.region || '未填区域')
  }
  return new Set(
    [...regionsByName.entries()].filter(([, regions]) => regions.size > 1).map(([name]) => name),
  )
})

function showNotice(ok: boolean, text: string) {
  notice.value = { ok, text }
}

async function searchCandidates() {
  candidates.value = queryLocationCandidates({ ...query.value })
}

function resetQuery() {
  query.value = { ...DEFAULT_QUERY }
  void searchCandidates()
}

async function loadDeliveries() {
  const page = await listEntries('exportlog')
  deliveries.value = page.items
}

async function reloadAll() {
  await Promise.all([searchCandidates(), loadDeliveries()])
}

function isSameNameCrossSlope(candidate: CandidateView): boolean {
  // 当前查询结果中同一点名出现在多个坡向时，提示同名异点风险。
  return crossSlopeNames.value.has(candidate.pointName)
}

function pickCandidate(candidate: CandidateView) {
  if (!candidate.withinTolerance) {
    showNotice(false, `候选 ${candidate.locationNo} 误差 ${candidate.accuracyText} 超过可接受上限，不能带入申请。`)
    return
  }
  if (candidate.deliveryState === '已发出') {
    showNotice(false, `候选 ${candidate.locationNo} 已随回执 ${candidate.receiptNo} 发出，不能重复交付。`)
    return
  }
  applyCandidate.value = candidate
  applyError.value = ''
  applyForm.value = {
    scope: `${candidate.region}·${candidate.pointName} ${candidate.window} 取证定位交付（来源 ${candidate.locationNo}，误差${candidate.accuracyText}）`,
    receiver: '陈砚',
    deliveredAt: '2026-11-20 15:30',
    toleranceMeters: query.value.toleranceMeters || String(candidate.accuracyMeters ?? 30),
    owner: '林岚',
    note: '',
  }
}

function closeApply() {
  applyCandidate.value = null
  applyError.value = ''
}

async function submitApply() {
  if (!applyCandidate.value) return
  submitting.value = true
  applyError.value = ''
  try {
    const outcome = submitDeliveryApplication({
      locationId: applyCandidate.value.id,
      receiver: applyForm.value.receiver,
      deliveredAt: applyForm.value.deliveredAt,
      scope: applyForm.value.scope,
      owner: applyForm.value.owner,
      note: applyForm.value.note,
      toleranceMeters: applyForm.value.toleranceMeters,
    })
    if (!outcome.ok) {
      applyError.value = outcome.message
      return
    }
    closeApply()
    showNotice(true, outcome.message)
    await reloadAll()
  } catch (error) {
    applyError.value = error instanceof Error ? error.message : '提交失败'
  } finally {
    submitting.value = false
  }
}

function openSupplementFromQuery() {
  supplementContextDeliveryId.value = undefined
  supplementError.value = ''
  supplementForm.value = {
    pointName: query.value.pointName.trim(),
    region: query.value.region.trim() || '南坡',
    window: query.value.window.trim(),
    locatedAt: '2026-11-18 10:12',
    coordinate: 'N29.87715° E102.12428°',
    accuracy: '',
    owner: '周岭',
    note: '',
  }
  supplementOpen.value = true
}

function openSupplementForDelivery(row: EntryRow) {
  const bindingRaw = row['申请绑定']
  let binding: Record<string, string> = {}
  if (typeof bindingRaw === 'string' && bindingRaw) {
    try {
      binding = JSON.parse(bindingRaw) as Record<string, string>
    } catch {
      binding = {}
    }
  }
  supplementContextDeliveryId.value = Number(row.id)
  supplementError.value = ''
  supplementForm.value = {
    pointName: String(binding.pointName ?? row['采用点位'] ?? query.value.pointName),
    region: String(binding.region ?? row['采用区域'] ?? query.value.region ?? '南坡'),
    window: String(binding.window ?? row['观测时段'] ?? query.value.window),
    locatedAt: '2026-11-18 10:12',
    coordinate: 'N29.87715° E102.12428°',
    accuracy: '',
    owner: String(row['负责人'] ?? '周岭'),
    note: `对应交付申请 ${String(row['登记编号'] ?? row.id)} 的确认前补报`,
  }
  supplementOpen.value = true
}

async function submitSupplement() {
  submitting.value = true
  supplementError.value = ''
  try {
    const outcome = supplementLocation({
      pointName: supplementForm.value.pointName,
      region: supplementForm.value.region,
      window: supplementForm.value.window,
      locatedAt: supplementForm.value.locatedAt,
      coordinate: supplementForm.value.coordinate,
      accuracy: supplementForm.value.accuracy,
      owner: supplementForm.value.owner,
      note: supplementForm.value.note,
      relatedDeliveryId: supplementContextDeliveryId.value,
    })
    if (!outcome.ok) {
      supplementError.value = outcome.message
      return
    }
    supplementOpen.value = false
    showNotice(true, outcome.message)
    await reloadAll()
  } catch (error) {
    supplementError.value = error instanceof Error ? error.message : '补报失败'
  } finally {
    submitting.value = false
  }
}

async function confirmDelivery(row: EntryRow) {
  try {
    const outcome = confirmDeliveryReceipt(Number(row.id))
    showNotice(outcome.ok, outcome.message)
    if (outcome.ok && outcome.receipt) {
      receiptView.value = outcome.receipt
    }
    await reloadAll()
  } catch (error) {
    showNotice(false, error instanceof Error ? error.message : '确认交付失败')
  }
}

function viewReceipt(row: EntryRow) {
  const receipt = parseReceiptRow(row)
  if (receipt) {
    receiptView.value = receipt
  } else {
    showNotice(false, '该交付记录没有可解析的回执快照')
  }
}

function recheckFromDelivery(row: EntryRow) {
  const receipt = parseReceiptRow(row)
  const ref = receipt?.receiptNo ?? String(row['回执编号'] ?? '')
  if (!ref) {
    showNotice(false, '该交付记录暂无回执编号')
    return
  }
  void router.push({ path: '/location', query: { recheck: ref } })
}

function goRecheck() {
  if (!receiptView.value) return
  void router.push({ path: '/location', query: { recheck: receiptView.value.receiptNo } })
}

function closeReceipt() {
  receiptView.value = null
}

async function withdrawDelivery(row: EntryRow) {
  try {
    const outcome = await applyGenericAction('exportlog', Number(row.id), '撤回记录')
    showNotice(outcome.ok, outcome.message)
    await loadDeliveries()
  } catch (error) {
    showNotice(false, error instanceof Error ? error.message : '撤回失败')
  }
}

function statusClass(status: string): string {
  if (status === '已确认') return 'confirmed'
  if (status === '待确认') return 'pending'
  if (status === '已撤回') return 'withdrawn'
  return 'draft'
}

function roleLabel(role: string): string {
  switch (role) {
    case 'adopted':
      return '实际采用'
    case 'over-tolerance':
      return '超差排除'
    case 'supplement':
      return '补报补充'
    default:
      return '同段记录'
  }
}

function roleBadgeClass(role: string): string {
  switch (role) {
    case 'adopted':
      return 'sent'
    case 'over-tolerance':
      return 'bad'
    case 'supplement':
      return 'available'
    default:
      return 'neutral'
  }
}

onMounted(reloadAll)
</script>

<style scoped>
.delivery-console {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.console-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  flex-wrap: wrap;
}
.console-head h2 {
  margin: 0 0 6px;
}
.console-desc {
  margin: 0;
  max-width: 980px;
  font-size: 13px;
  line-height: 1.8;
  color: var(--muted);
}
.notice {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  border-radius: 10px;
  padding: 11px 14px;
  font-size: 13px;
  line-height: 1.7;
}
.notice.ok {
  background: #e9f5ec;
  border: 1px solid #9ccfaa;
  color: #1d5c33;
}
.notice.error {
  background: #fdeceb;
  border: 1px solid #f0b4ae;
  color: #8a2418;
}
.notice-close {
  margin-left: auto;
  border: none;
  background: none;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  color: inherit;
  padding: 0 2px;
}
.stat-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 12px;
}
.stat-card {
  background: #fff;
  border: 1px solid var(--border);
  border-top: 3px solid #708c70;
  border-radius: 10px;
  padding: 12px 16px;
}
.stat-label {
  display: block;
  font-size: 12px;
  color: var(--muted);
}
.stat-value {
  font: 600 24px/1.5 'IBM Plex Mono', monospace;
  color: #192e27;
}
.panel {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 16px 18px;
}
.panel-title-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.panel-title-row h3 {
  margin: 0;
  font-size: 17px;
  color: #192e27;
}
.panel-hint {
  font-size: 12px;
  color: var(--muted);
}
.query-bar {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
  align-items: end;
  background: #f7faf8;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px;
}
.q-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12px;
  color: var(--muted);
}
.q-field.grow {
  grid-column: span 2;
}
.q-field.narrow {
  max-width: 150px;
}
.q-field input {
  font: inherit;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 8px 10px;
  min-height: 40px;
  background: #fff;
  color: #192e27;
}
.q-actions {
  display: flex;
  gap: 8px;
}
.rule-hint {
  margin: 10px 2px 12px;
  font-size: 12px;
  line-height: 1.8;
  color: #50665e;
}
.table-scroll {
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: 10px;
}
.data-table {
  width: 100%;
  border-collapse: collapse;
  background: #fff;
  font-size: 13px;
}
.data-table th,
.data-table td {
  border-bottom: 1px solid #e6ede7;
  padding: 10px 12px;
  text-align: left;
  vertical-align: top;
}
.data-table th {
  background: #e6ede7;
  color: #344e40;
  white-space: nowrap;
}
.data-table tr:last-child td {
  border-bottom: none;
}
.mono {
  font-family: 'IBM Plex Mono', ui-monospace, monospace;
  font-size: 12.5px;
}
.small-text {
  font-size: 12px;
  word-break: break-all;
}
.cell-sub {
  display: block;
  margin-top: 3px;
  font-size: 11.5px;
  color: var(--muted);
  line-height: 1.5;
}
.scope-cell {
  min-width: 220px;
  line-height: 1.6;
}
.btn.small {
  min-height: 32px;
  padding: 4px 10px;
  font-size: 12.5px;
}
.btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.link-btn {
  border: none;
  background: none;
  color: var(--brand);
  cursor: pointer;
  padding: 4px 2px;
  font-size: 13px;
  min-height: auto;
  text-align: left;
}
.link-btn.danger {
  color: #b42318;
}
.row-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 10px;
  align-items: center;
  min-width: 220px;
}
.badge {
  display: inline-block;
  border-radius: 999px;
  padding: 2px 10px;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}
.badge.ok {
  background: #e9f5ec;
  color: #1d5c33;
}
.badge.bad {
  background: #fdeceb;
  color: #8a2418;
}
.badge.sent {
  background: #e7eefc;
  color: #1d4ed8;
}
.badge.available {
  background: #eef2f7;
  color: #334155;
}
.badge.neutral {
  background: #f1f5f9;
  color: #475569;
}
.status-pill {
  display: inline-block;
  border-radius: 999px;
  padding: 2px 10px;
  font-size: 12px;
  font-weight: 700;
}
.status-pill.confirmed {
  background: #e9f5ec;
  color: #1d5c33;
}
.status-pill.pending {
  background: #fdf3e0;
  color: #9a6208;
}
.status-pill.withdrawn {
  background: #f1f5f9;
  color: #64748b;
}
.status-pill.draft {
  background: #eef2f7;
  color: #475569;
}
.slope-tag {
  display: inline-block;
  margin-left: 6px;
  border-radius: 6px;
  padding: 1px 8px;
  font-size: 11.5px;
  font-weight: 700;
  background: #e6ede7;
  color: #344e40;
}
.slope-tag.south {
  background: #fdeed8;
  color: #9a5b06;
}
.slope-tag.north {
  background: #e3edf7;
  color: #1d4e89;
}
.warn-tag {
  display: inline-block;
  margin-left: 6px;
  border-radius: 6px;
  padding: 1px 8px;
  font-size: 11.5px;
  font-weight: 700;
  background: #fdeceb;
  color: #8a2418;
}
.muted {
  color: var(--muted);
  font-size: 12px;
}
.receipt-no-text {
  color: #163e32;
}
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgb(15 23 42 / 38%);
  display: grid;
  place-items: center;
  padding: 20px;
  z-index: 30;
}
.modal {
  width: min(620px, 100%);
  max-height: 90vh;
  overflow: auto;
  background: #fff;
  border-radius: 14px;
  padding: 22px 24px;
  box-shadow: 0 24px 60px rgb(15 23 42 / 25%);
}
.modal.wide {
  width: min(860px, 100%);
}
.modal h3 {
  margin: 0 0 12px;
  font-size: 19px;
}
.modal-hint {
  margin: 0 0 12px;
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--muted);
}
.form-error {
  background: #fdeceb;
  border: 1px solid #f0b4ae;
  color: #8a2418;
  border-radius: 8px;
  padding: 9px 12px;
  font-size: 13px;
  margin-bottom: 12px;
}
.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.create-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12px;
  color: var(--muted);
}
.create-field.full {
  grid-column: 1 / -1;
}
.create-field input {
  width: 100%;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 8px 10px;
  font: inherit;
  min-height: 40px;
}
.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 18px;
  flex-wrap: wrap;
}
.bound-card,
.adopted-card {
  background: #f4f8f5;
  border: 1px solid #cddbd3;
  border-radius: 10px;
  padding: 12px 16px;
  margin-bottom: 14px;
}
.bound-card h4,
.adopted-card h4,
.related-box h4,
.rationale-box h4 {
  margin: 0 0 8px;
  font-size: 14px;
  color: #344e40;
}
.bound-card dl,
.adopted-card dl {
  display: grid;
  grid-template-columns: 96px 1fr;
  gap: 5px 12px;
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
}
.bound-card dt,
.adopted-card dt {
  color: var(--muted);
}
.bound-card dd,
.adopted-card dd {
  margin: 0;
  word-break: break-all;
}
.receipt-modal {
  padding: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}
.receipt-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  padding: 20px 24px 14px;
  border-bottom: 1px solid #e6ede7;
  background: linear-gradient(180deg, #f4f8f5, #fff);
}
.receipt-head h3 {
  margin: 0;
}
.receipt-no {
  margin: 4px 0 0;
  font-size: 15px;
  color: #175849;
  font-weight: 700;
}
.icon-close {
  border: none;
  background: none;
  font-size: 24px;
  line-height: 1;
  cursor: pointer;
  color: var(--muted);
  padding: 2px 6px;
}
.receipt-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 10px 16px;
  padding: 16px 24px 4px;
}
.receipt-field {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 12px;
  color: var(--muted);
}
.receipt-field strong {
  font-size: 13.5px;
  color: #192e27;
}
.receipt-modal .adopted-card,
.receipt-modal .related-box,
.receipt-modal .rationale-box {
  margin: 12px 24px 0;
}
.related-box .check-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
}
.related-box .check-table th,
.related-box .check-table td {
  border-bottom: 1px solid #e6ede7;
  padding: 7px 10px;
  text-align: left;
  vertical-align: top;
}
.related-box .check-table th {
  background: #e6ede7;
}
.rationale-box {
  background: #fffdf5;
  border: 1px solid #e7d9b8;
  border-radius: 10px;
  padding: 12px 16px;
}
.rationale-box p {
  margin: 0;
  font-size: 13px;
  line-height: 1.9;
  color: #4a3f22;
}
.receipt-modal .modal-actions {
  padding: 16px 24px 20px;
  margin-top: 8px;
}
@media (max-width: 720px) {
  .form-grid {
    grid-template-columns: 1fr;
  }
  .q-field.grow,
  .q-field.narrow {
    grid-column: auto;
    max-width: none;
  }
  .receipt-modal {
    max-height: 92dvh;
  }
}
</style>
