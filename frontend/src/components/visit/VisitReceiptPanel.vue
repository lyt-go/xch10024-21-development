<template>
  <section class="receipt-panel" data-testid="visit-receipt-panel" aria-labelledby="visit-receipt-title">
    <div class="panel-head">
      <div>
        <h3 id="visit-receipt-title">凭交付回执确认到访</h3>
        <p class="panel-desc">
          接收人到达现场后，输入交付回执编号，系统按回执载明的<strong>点位</strong>与<strong>定位来源</strong>确认一次实际到达；
          同名不同坡向的回执（如北坡回执确认南坡到访）会被拒绝，同一份回执只能确认一次。
        </p>
      </div>
    </div>

    <form class="receipt-form" @submit.prevent="submit">
      <label class="field">
        <span>交付回执编号</span>
        <input
          v-model="receiptCode"
          data-testid="visit-receipt-code"
          placeholder="例如 HZ-20261120-S02"
          autocomplete="off"
        />
      </label>

      <label class="field">
        <span>选择本次到访记录（可选）</span>
        <select
          v-model="targetVisitId"
          data-testid="visit-target-select"
          @change="onSelectVisit"
        >
          <option value="">不关联已有到访记录（按下方点位登记）</option>
          <option v-for="visit in visitOptions" :key="String(visit.id)" :value="visit.id">
            #{{ visit.id }} {{ visit['登记编号'] }} · {{ visit['区域名称'] || '区域未填' }}·{{ visit['点位名称'] }} · {{ visit.status }}
          </option>
        </select>
      </label>

      <label class="field">
        <span>实际到访点位名称</span>
        <input v-model="pointName" data-testid="visit-point-name" placeholder="例如 鹰嘴崖" autocomplete="off" />
      </label>

      <label class="field">
        <span>实际到访区域 / 坡向</span>
        <input v-model="region" data-testid="visit-region" placeholder="例如 南坡" autocomplete="off" />
      </label>

      <label class="field">
        <span>到访确认人</span>
        <input v-model="observer" data-testid="visit-observer" placeholder="接收人姓名" autocomplete="off" />
      </label>

      <label class="field">
        <span>实际到达时刻</span>
        <input v-model="visitedAt" data-testid="visit-at" placeholder="2026-11-20 09:10" autocomplete="off" />
      </label>

      <div class="form-actions">
        <button class="btn primary" type="submit" data-testid="visit-confirm-btn" :disabled="submitting">
          {{ submitting ? '确认中…' : '凭回执确认到访' }}
        </button>
      </div>
    </form>

    <div v-if="result" class="result-box" :class="result.ok ? 'ok' : 'error'" role="status">
      <p v-if="result.ok" data-testid="visit-receipt-success">{{ result.message }}</p>
      <template v-else>
        <p data-testid="visit-receipt-error">{{ result.message }}</p>
        <div v-if="result.mismatch" class="mismatch-detail" data-testid="visit-mismatch-detail">
          <dl>
            <dt>回执载明点位</dt>
            <dd>{{ result.mismatch.receiptRegion }}·{{ result.mismatch.receiptPoint }}（{{ result.mismatch.receiptSourceNo }}，误差{{ result.mismatch.receiptAccuracy }}）</dd>
            <dt>本次登记到访点位</dt>
            <dd>{{ result.mismatch.targetRegion || '（未填区域）' }}·{{ result.mismatch.targetPoint || '（未填点位）' }}</dd>
          </dl>
          <p class="mismatch-tip">请改用与到访点位同一坡向的交付回执；南坡定位资料仍可通过南坡回执正常确认。</p>
        </div>
      </template>
    </div>

    <div class="receipt-hints">
      <h4>本机已有回执（点击编号填入）</h4>
      <div class="chip-list">
        <button
          v-for="receipt in receipts"
          :key="receipt.receiptNo"
          type="button"
          class="receipt-chip"
          :class="{ used: receipt.visitConfirmed }"
          :data-testid="`visit-receipt-chip-${receipt.receiptNo}`"
          @click="fillReceipt(receipt.receiptNo)"
        >
          <strong>{{ receipt.receiptNo }}</strong>
          <span>{{ receipt.adopted.region }}·{{ receipt.adopted.pointName }} · {{ receipt.adopted.locationNo }} · 误差{{ receipt.adopted.accuracyText }}</span>
          <em>{{ receipt.visitConfirmed ? `已用于到访确认 ${receipt.visitNo ?? ''}` : '未用于到访确认' }}</em>
        </button>
        <span v-if="!receipts.length" class="muted">暂无已出具的交付回执。</span>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'

import { confirmVisitByReceipt, listDeliveryReceipts, listEntries } from '@/api/local-service'
import type { DeliveryReceipt, EntryRow, VisitReceiptResult } from '@/data/types'

const emit = defineEmits<{ (event: 'changed'): void }>()

const receiptCode = ref('')
const targetVisitId = ref<number | ''>('')
const pointName = ref('鹰嘴崖')
const region = ref('南坡')
const observer = ref('陈砚')
const visitedAt = ref('2026-11-20 09:10')
const submitting = ref(false)
const result = ref<VisitReceiptResult | null>(null)
const visitOptions = ref<EntryRow[]>([])
const receipts = ref<DeliveryReceipt[]>([])

async function loadOptions() {
  const page = await listEntries('visit')
  visitOptions.value = page.items
  receipts.value = listDeliveryReceipts()
}

function onSelectVisit() {
  const id = targetVisitId.value
  if (id === '') return
  const visit = visitOptions.value.find((row) => Number(row.id) === Number(id))
  if (visit) {
    pointName.value = String(visit['点位名称'] ?? '')
    region.value = String(visit['区域名称'] ?? '')
    observer.value = String(visit['观察人员'] ?? observer.value)
    visitedAt.value = String(visit['到访时刻'] ?? visitedAt.value)
  }
}

function fillReceipt(code: string) {
  receiptCode.value = code
  result.value = null
  const receipt = receipts.value.find((item) => item.receiptNo === code)
  if (receipt && targetVisitId.value === '') {
    pointName.value = receipt.adopted.pointName
    region.value = receipt.adopted.region
    observer.value = receipt.receiver || observer.value
  }
}

async function submit() {
  submitting.value = true
  result.value = null
  try {
    const payload = {
      receiptNo: receiptCode.value,
      pointName: pointName.value,
      region: region.value,
      observer: observer.value,
      visitedAt: visitedAt.value,
      targetVisitId: targetVisitId.value === '' ? undefined : Number(targetVisitId.value),
    }
    const outcome = confirmVisitByReceipt(payload)
    result.value = outcome
    if (outcome.ok) {
      receiptCode.value = ''
      await loadOptions()
      emit('changed')
    } else {
      await loadOptions()
    }
  } catch (error) {
    result.value = {
      ok: false,
      message: error instanceof Error ? error.message : '到访确认失败',
    }
  } finally {
    submitting.value = false
  }
}

onMounted(loadOptions)
</script>

<style scoped>
.receipt-panel {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 18px 20px;
  margin: 0 0 18px;
  box-shadow: 0 1px 2px rgb(25 46 39 / 4%);
}
.panel-head h3 {
  margin: 0 0 6px;
  font-size: 18px;
  color: #192e27;
}
.panel-desc {
  margin: 0 0 14px;
  font-size: 13px;
  line-height: 1.7;
  color: var(--muted);
  max-width: 920px;
}
.receipt-form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px 14px;
  align-items: end;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12px;
  color: var(--muted);
}
.field input,
.field select {
  font: inherit;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 8px 10px;
  background: #fff;
  color: #192e27;
  min-height: 40px;
}
.form-actions {
  grid-column: 1 / -1;
  display: flex;
}
.result-box {
  margin-top: 14px;
  border-radius: 8px;
  padding: 12px 14px;
  font-size: 13px;
  line-height: 1.7;
}
.result-box.ok {
  background: #e9f5ec;
  border: 1px solid #9ccfaa;
  color: #1d5c33;
}
.result-box.error {
  background: #fdeceb;
  border: 1px solid #f0b4ae;
  color: #8a2418;
}
.result-box p {
  margin: 0;
}
.mismatch-detail {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed #e0a39c;
}
.mismatch-detail dl {
  display: grid;
  grid-template-columns: 110px 1fr;
  gap: 4px 10px;
  margin: 0 0 8px;
}
.mismatch-detail dt {
  color: #9a3b2f;
  font-weight: 700;
}
.mismatch-detail dd {
  margin: 0;
}
.mismatch-tip {
  margin: 0;
  font-weight: 600;
}
.receipt-hints {
  margin-top: 16px;
  border-top: 1px solid #e6ede7;
  padding-top: 12px;
}
.receipt-hints h4 {
  margin: 0 0 8px;
  font-size: 13px;
  color: #344e40;
}
.chip-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.receipt-chip {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  border: 1px solid var(--border);
  background: #f7faf8;
  border-radius: 8px;
  padding: 8px 12px;
  cursor: pointer;
  text-align: left;
  min-height: auto;
}
.receipt-chip:hover {
  border-color: var(--brand);
}
.receipt-chip.used {
  opacity: 0.72;
  background: #eef2f7;
}
.receipt-chip strong {
  font-family: 'IBM Plex Mono', monospace;
  font-size: 13px;
  color: #163e32;
}
.receipt-chip span {
  font-size: 12px;
  color: #50665e;
}
.receipt-chip em {
  font-style: normal;
  font-size: 11px;
  color: #7a8a82;
}
.muted {
  color: var(--muted);
  font-size: 12px;
}
</style>
