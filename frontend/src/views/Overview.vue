<template>
  <section class="overview-page" data-testid="overview-page">
    <header class="overview-head">
      <div>
        <h2>运营概览</h2>
        <p class="overview-desc">野簿 · 现场记录工作台：各模块登记、筛选与状态流转都保存在本机浏览器中。</p>
      </div>
      <RouterLink class="btn primary" to="/exportlog" data-testid="overview-go-delivery">
        进入交付记录 →
      </RouterLink>
    </header>

    <div class="stat-row">
      <article v-for="card in overview.cards" :key="card.label" class="stat-card">
        <span class="stat-label">{{ card.label }}</span>
        <strong class="stat-value">{{ card.value }}</strong>
      </article>
    </div>

    <section class="chain-panel" data-testid="delivery-chain">
      <h3>本次交付核验链路</h3>
      <ol class="chain-steps">
        <li>
          <RouterLink to="/location">定位记录</RouterLink>
          <p>按点位（名称＋坡向）与观测时段查询<strong>已确认</strong>取证位置；南坡鹰嘴崖有 70 米（超差）与 18 米（可用）两条，北坡同名点 7 米不可替代。</p>
        </li>
        <li>
          <RouterLink to="/exportlog">交付记录</RouterLink>
          <p>把 18 米候选与可接受误差带入交付申请；确认返回前可补报同段 9 米定位；确认后出具唯一回执，回执写明实际采用来源与可交付理由。</p>
        </li>
        <li>
          <RouterLink to="/visit">到访记录</RouterLink>
          <p>接收人凭回执按回执点位与定位来源确认一次实际到达；北坡回执确认南坡到访会被拒绝，同一回执只能确认一次。</p>
        </li>
      </ol>
    </section>

    <section class="module-grid">
      <RouterLink
        v-for="item in overview.modules"
        :key="item.name"
        class="module-card"
        :to="`/${moduleKeys[item.name]}`"
        :data-testid="`overview-module-${moduleKeys[item.name]}`"
      >
        <span class="module-name">{{ item.name }}</span>
        <span class="module-meta">登记 {{ item.created }} · 待处理 {{ item.pending }} · 异常 {{ item.abnormal }}</span>
      </RouterLink>
    </section>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { loadOverview } from '@/api/local-service'
import type { OverviewResult } from '@/data/types'
import { MODULES } from '@/data/modules'

const overview = ref<OverviewResult>({ cards: [], modules: [] })

// 概览卡片按模块中文名跳转，键名来自模块元数据。
const moduleKeys: Record<string, string> = Object.fromEntries(MODULES.map((meta) => [meta.name, meta.key]))

onMounted(() => {
  overview.value = loadOverview()
})
</script>

<style scoped>
.overview-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.overview-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  flex-wrap: wrap;
}
.overview-head h2 {
  margin: 0 0 6px;
}
.overview-desc {
  margin: 0;
  color: var(--muted);
  font-size: 13px;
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
  padding: 14px 16px;
}
.stat-label {
  display: block;
  font-size: 12px;
  color: var(--muted);
}
.stat-value {
  font: 600 26px/1.5 'IBM Plex Mono', monospace;
}
.chain-panel {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 18px 20px;
}
.chain-panel h3 {
  margin: 0 0 12px;
  font-size: 17px;
}
.chain-steps {
  margin: 0;
  padding-left: 20px;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 14px;
}
.chain-steps li {
  font-size: 13px;
  line-height: 1.8;
  color: #33493f;
  padding-left: 4px;
}
.chain-steps a {
  font-weight: 700;
  font-size: 14px;
  color: var(--brand);
  text-decoration: none;
}
.chain-steps a:hover {
  text-decoration: underline;
}
.chain-steps p {
  margin: 6px 0 0;
}
.module-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 10px;
}
.module-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px 14px;
  text-decoration: none;
  color: #192e27;
  transition: border-color 0.15s, transform 0.15s;
}
.module-card:hover {
  border-color: var(--brand);
  transform: translateY(-1px);
}
.module-name {
  font-weight: 700;
  font-size: 14px;
}
.module-meta {
  font-size: 12px;
  color: var(--muted);
}
.btn {
  border: 1px solid var(--border);
  background: #fff;
  border-radius: 8px;
  padding: 8px 16px;
  cursor: pointer;
  text-decoration: none;
  font-size: 14px;
  display: inline-flex;
  align-items: center;
}
.btn.primary {
  background: var(--brand);
  border-color: var(--brand);
  color: #fff;
}
</style>
