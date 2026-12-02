<template>
  <section class="recheck-panel" data-testid="location-recheck-panel" aria-labelledby="recheck-title">
    <div class="panel-head">
      <div>
        <h3 id="recheck-title">回执来源重查</h3>
        <p class="panel-desc">
          输入交付回执编号（或定位登记编号），回到定位记录核对实际来源、精度与点位是否与回执一致。
        </p>
      </div>
    </div>

    <form class="recheck-form" @submit.prevent="runRecheck">
      <input
        v-model="refInput"
        data-testid="recheck-input"
        placeholder="回执编号 HZ-20261120-S02 或定位编号 LOCA-20261118-S18"
        autocomplete="off"
      />
      <button class="btn primary" type="submit" data-testid="recheck-btn" :disabled="loading">
        {{ loading ? '核对中…' : '重查定位来源' }}
      </button>
    </form>

    <div v-if="result" class="recheck-result" data-testid="recheck-result">
      <div class="verdict" :class="result.matched ? 'ok' : 'bad'" data-testid="recheck-verdict">
        <template v-if="result.matched">
          ✓ 来源、精度、点位全部对得上：回执/编号指向的定位记录与业务数据一致。
        </template>
        <template v-else>
          ✗ 未能完成全部核对：请检查编号是否正确，或定位记录是否仍在本机。
        </template>
      </div>

      <div v-if="result.receipt" class="receipt-line" data-testid="recheck-receipt">
        回执 <strong>{{ result.receipt.receiptNo }}</strong>（交付记录 {{ result.receipt.deliveryNo }}）
        实际采用：<strong>{{ result.receipt.adopted.locationNo }}</strong>
        （{{ result.receipt.adopted.region }}·{{ result.receipt.adopted.pointName }}，误差{{ result.receipt.adopted.accuracyText }}）
      </div>

      <table v-if="result.checks.length" class="check-table" data-testid="recheck-checks">
        <thead>
          <tr>
            <th>核对项</th>
            <th>回执/凭据记载</th>
            <th>定位记录实际值</th>
            <th>结果</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="check in result.checks" :key="check.label" :data-testid="`recheck-check-${check.label}`">
            <td>{{ check.label }}</td>
            <td>{{ check.expected || '—' }}</td>
            <td>{{ check.actual || '—' }}</td>
            <td>
              <span class="check-badge" :class="check.ok ? 'ok' : 'bad'">
                {{ check.ok ? '一致' : '不一致' }}
              </span>
            </td>
          </tr>
        </tbody>
      </table>

      <div v-if="result.location" class="location-detail" :data-testid="`recheck-location-${result.location.id}`">
        <h4>定位记录明细（id={{ result.location.id }}，状态：{{ result.location.status }}）</h4>
        <dl>
          <dt>登记编号</dt><dd>{{ result.location['登记编号'] }}</dd>
          <dt>点位 / 区域</dt><dd>{{ result.location['点位名称'] }} · {{ result.location['区域名称'] }}</dd>
          <dt>观测时段</dt><dd>{{ result.location['观测时段'] }}</dd>
          <dt>定位时刻</dt><dd>{{ result.location['定位时刻'] }}</dd>
          <dt>经纬坐标</dt><dd>{{ result.location['经纬坐标'] }}</dd>
          <dt>定位精度</dt><dd>{{ result.location['定位精度'] }}</dd>
          <dt>取证来源</dt><dd>{{ result.location['取证来源'] ?? '定位记录' }}</dd>
          <dt>附注</dt><dd>{{ result.location['附注'] ?? '—' }}</dd>
        </dl>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import { recheckLocationSource } from '@/api/local-service'
import type { RecheckResult } from '@/data/types'

const route = useRoute()
const refInput = ref('')
const loading = ref(false)
const result = ref<RecheckResult | null>(null)

function runRecheck() {
  const key = refInput.value.trim()
  if (!key) {
    result.value = null
    return
  }
  loading.value = true
  try {
    result.value = recheckLocationSource(key)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  const initial = route.query.recheck
  if (typeof initial === 'string' && initial.trim()) {
    refInput.value = initial.trim()
    runRecheck()
  }
})

watch(
  () => route.query.recheck,
  (value) => {
    if (typeof value === 'string' && value.trim()) {
      refInput.value = value.trim()
      runRecheck()
    }
  },
)
</script>

<style scoped>
.recheck-panel {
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
}
.recheck-form {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.recheck-form input {
  flex: 1 1 320px;
  font: inherit;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 8px 10px;
  min-height: 40px;
}
.recheck-result {
  margin-top: 14px;
}
.verdict {
  border-radius: 8px;
  padding: 10px 14px;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 12px;
}
.verdict.ok {
  background: #e9f5ec;
  border: 1px solid #9ccfaa;
  color: #1d5c33;
}
.verdict.bad {
  background: #fdeceb;
  border: 1px solid #f0b4ae;
  color: #8a2418;
}
.receipt-line {
  font-size: 13px;
  line-height: 1.7;
  background: #f4f8f5;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px 12px;
  margin-bottom: 12px;
}
.check-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
}
.check-table th,
.check-table td {
  border-bottom: 1px solid #e6ede7;
  padding: 8px 10px;
  text-align: left;
  vertical-align: top;
}
.check-table th {
  background: #e6ede7;
  color: #344e40;
}
.check-badge {
  display: inline-block;
  border-radius: 999px;
  padding: 2px 10px;
  font-size: 12px;
  font-weight: 700;
}
.check-badge.ok {
  background: #e9f5ec;
  color: #1d5c33;
}
.check-badge.bad {
  background: #fdeceb;
  color: #8a2418;
}
.location-detail {
  margin-top: 12px;
  border: 1px dashed var(--border);
  border-radius: 8px;
  padding: 10px 14px;
}
.location-detail h4 {
  margin: 0 0 8px;
  font-size: 13px;
  color: #344e40;
}
.location-detail dl {
  display: grid;
  grid-template-columns: 96px 1fr;
  gap: 4px 10px;
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
}
.location-detail dt {
  color: var(--muted);
}
.location-detail dd {
  margin: 0;
  word-break: break-all;
}
</style>
