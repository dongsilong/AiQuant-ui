<template>
  <div class="p-2 app-container quant-terminal-page">
    <div class="terminal-workspace" :class="{ 'is-slope-open': slopePanelVisible }">
      <div class="terminal-main">
    <el-card shadow="never" class="terminal-card">
      <div class="terminal-overview">
        <div class="account-control">
          <span class="overview-label">交易账户</span>
          <el-select v-model="credentialId" placeholder="选择账户" @change="refresh" size="small">
            <el-option v-for="item in credentials" :key="item.id" :label="item.accountName" :value="item.id" />
          </el-select>
        </div>
        <span v-if="!credentialCatalogReady" class="overview-sync-status" role="status">交易账户加载中，失败后自动重试</span>
        <span v-else-if="credentialId && !accountSnapshotAvailable" class="overview-sync-status" role="status">{{ accountSyncPending ? ('后台同步中，显示上次确认数据' + (cachedFunds?.verifiedAt ? `（${formatQuantTime(cachedFunds.verifiedAt)}）` : '')) : '账户数据待核实，平仓暂不可用' }}</span>
        <el-button class="overview-refresh" link type="primary" :loading="loading" @click="refresh">刷新</el-button>
      </div>
      <div class="chart-layout">
        <el-card shadow="never" class="chart-main">
          <div class="chart-toolbar">
            <div class="toolbar-control symbol-control">
              <span class="toolbar-label">交 易 对</span>
              <el-select
                v-model="symbol"
                class="chart-symbol-select"
                filterable
                remote
                size="small"
                reserve-keyword
                placeholder="搜索交易对"
                :remote-method="searchSymbols"
                :loading="symbolLoading"
                @change="handleSymbolChange"
              >
                <el-option v-for="item in symbolOptions" :key="item.id" :label="item.symbol" :value="item.symbol">
                  <span class="symbol-option" :class="{ favorite: item.favorite }">
                    {{ item.favorite ? '★ ' : '' }}{{ item.symbol }}
                  </span>
                </el-option>
              </el-select>
            </div>
            <div class="toolbar-control period-control">
              <span class="toolbar-label">周期</span>
              <el-radio-group v-model="currentInterval" size="small" @change="loadKline">
                <el-radio-button
                  v-for="dict in quant_kline_period"
                  :key="dict.value"
                  :value="dict.value"
                  :label="dict.label"
                  class="control-group-item"
                />
              </el-radio-group>
            </div>
            <span v-if="otherIndicatorOptions.length" class="toolbar-divider" />
            <div class="toolbar-control indicator-control">
              <el-dropdown
                trigger="click"
                :hide-on-click="false"
                popper-class="ma-indicator-dropdown"
                @command="toggleMaPeriod"
              >
                <el-button class="indicator-button" size="small" :type="maEnabled && maPeriods.length ? 'primary' : ''">
                  MA <span class="indicator-dropdown-caret">▾</span>
                </el-button>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item
                      v-for="maPeriod in maPeriodOptions"
                      :key="maPeriod"
                      :command="maPeriod"
                      :class="{ 'is-selected': maPeriods.includes(maPeriod) }"
                    >
                      <span class="indicator-dropdown-option">
                        <span class="indicator-dropdown-check" aria-hidden="true">
                          {{ maPeriods.includes(maPeriod) ? '✓' : '' }}
                        </span>
                        MA{{ maPeriod }}
                      </span>
                    </el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
              <el-dropdown
                trigger="click"
                :hide-on-click="false"
                popper-class="ema-indicator-dropdown"
                @command="toggleEmaPeriod"
              >
                <el-button class="indicator-button" size="small" :type="emaEnabled && emaPeriods.length ? 'primary' : ''">
                  EMA <span class="indicator-dropdown-caret">▾</span>
                </el-button>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item
                      v-for="emaPeriod in emaPeriodOptions"
                      :key="emaPeriod"
                      :command="emaPeriod"
                      :class="{ 'is-selected': emaPeriods.includes(emaPeriod) }"
                    >
                      <span class="indicator-dropdown-option">
                        <span class="indicator-dropdown-check" aria-hidden="true">
                          {{ emaPeriods.includes(emaPeriod) ? '✓' : '' }}
                        </span>
                        EMA{{ emaPeriod }}
                      </span>
                    </el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
              <el-button
                v-for="tool in otherIndicatorOptions"
                :key="tool.value"
                class="indicator-button"
                size="small"
                :type="indicators.includes(tool.value) ? 'primary' : ''"
                @click="toggleIndicator(tool.value)"
              >
                {{ tool.label }}
              </el-button>
            </div>
            <div class="protection-legend">
              <span v-if="chartProtectionLines.length">
                <span v-if="chartProtectionLines.some(line => line.kind === 'takeProfit')" class="take-profit">
                  交易所止盈
                </span>
                <span v-if="chartProtectionLines.some(line => line.kind === 'stopLoss')" class="stop-loss">
                  交易所止损
                </span>
              </span>
              <span class="chart-countdown">
                剩余
                <strong>{{ candleCountdown }}</strong>
              </span>
            </div>
          </div>
          <div class="kline-chart-wrap">
            <div ref="chartRef" v-loading="chartLoading" class="kline-chart" />
          </div>
        </el-card>
        <div class="chart-side">
          <el-card shadow="never" class="side-card account-card">
            <template #header><b>账户资金</b></template>
            <div v-if="displayAccount" class="fund">
              <strong>{{ displayAccountEquity === undefined ? '—' : formatFixed(displayAccountEquity, 2) + ' USDT' }}</strong>
              <dl>
                <dt>钱包余额</dt>
                <dd>{{ formatFixed(displayAccount.walletBalance, 2) }}</dd>
                <dt>可用余额</dt>
                <dd>{{ formatFixed(displayAccount.availableBalance, 2) }}</dd>
                <dt>未实现盈亏</dt>
                <dd :class="{ 'fund-positive': compareDecimal(displayUnrealizedPnl, '0') === 1, 'fund-negative': compareDecimal(displayUnrealizedPnl, '0') === -1 }">
                  {{ displayUnrealizedPnl === undefined ? '—' : formatFixed(displayUnrealizedPnl, 2) }}
                </dd>
                <dt>当日收益率<small v-if="dailyBaselineObservedAt" class="fund-baseline">({{ dailyBaselineObservedAt }})</small></dt>
                <dd :class="{ 'fund-positive': compareDecimal(displayDailyReturnRate, '0') === 1, 'fund-negative': compareDecimal(displayDailyReturnRate, '0') === -1 }">
                  {{ displayDailyReturnRate === undefined ? '—' : `${formatFixed(displayDailyReturnRate, 2)}%` }}
                </dd>
              </dl>
              <!--<small v-if="unrealizedPnlStale" class="fund-stale">行情暂未更新，当前为最近一次有效估值</small>-->
            </div>
            <el-empty v-else description="暂无账户数据" />
          </el-card>
          <el-card shadow="never" class="side-card strategy-side-card" v-hasPermi="['quant:terminal:slope']">
            <template #header>
              <div class="section-head">
                <b>策略实例</b>
                <span>可直接启停</span>
              </div>
            </template>
            <el-select
              v-model="strategyId"
              class="strategy-select"
              clearable
              placeholder="筛选策略"
            >
              <el-option v-for="item in strategies" :key="item.id" :label="item.strategyName" :value="item.id" />
            </el-select>
            <div v-if="visibleInstances.length" class="strategy-grid">
              <div v-for="item in visibleInstances" :key="item.id" class="strategy">
                <div>
                  <!--<div class="strategy-actions">
                    <el-button
                      size="small"
                      :type="item.status === 'RUNNING' || item.status === '1' ? 'danger' : 'primary'"
                      @click="toggleStrategy(item)"
                    >
                      {{ item.status === 'RUNNING' || item.status === '1' ? '停止策略' : '启动策略' }}
                    </el-button>
                  </div>-->
                  <b>{{ item.strategyName || '策略实例' }}</b>
                  <p>
                    {{ item.accountName || '-' }} ·
                    <el-link v-if="item.symbol" type="primary" :underline="'never'" @click.stop="selectRowSymbol(item)">
                      {{ item.symbol }}
                    </el-link>
                    <span v-else>{{ symbol }}</span>
                    <el-switch
                      class="strategy-symbol-toggle"
                      :model-value="item.runtimeActive === true"
                      :loading="strategyInstanceToggling.has(String(item.id))"
                      :disabled="(!item.strategyEnabled && !item.runtimeActive) || strategyInstanceToggling.has(String(item.id))"
                      active-text="开"
                      inactive-text="停"
                      inline-prompt
                      @change="enabled => toggleStrategyInstance(item, Boolean(enabled))"
                    />
                  </p>
                  <small>
                    <div>实例：{{ item.runtimeActive ? '运行中' : item.status === 'RUNNING' && item.strategyEnabled ? '启动中（等待运行租约）' : item.status || 'UNKNOWN' }}（{{ item.lastSignalAt ? formatQuantLocalTime(item.lastSignalAt) : '暂无信号' }}）</div>
                    <div>策略：{{ item.strategyEnabled ? '已开启' : '未开启' }}</div>
                    <div title="此状态仅表示交易对的开仓开关。已有持仓的本地保护依赖策略运行时继续运行。">
                      交易对：{{ item.runtimeEnabled === false ? '已暂停开仓' : '允许评估开仓' }}
                    </div>
                    <!--<el-button
                      v-if="item.status === 'RUNNING' && !item.runtimeActive && item.strategyEnabled"
                      link
                      type="warning"
                      size="small"
                      @click="toggleStrategyInstance(item, false)"
                    >取消启动</el-button>-->
                  </small>
                </div>
              </div>
            </div>
            <el-empty v-else description="暂无可运行策略" />
          </el-card>
        </div>
      </div>

      <el-card shadow="never" class="table-card">
        <el-tabs v-model="activeTab" @tab-change="handleDataTab">
          <el-tab-pane label="当前持仓" name="positions">
            <el-table
              class="terminal-data-table"
              scrollbar-always-on
              :data="displayPositionRows"
              :empty-text="accountSnapshotAvailable || cachedFunds ? '暂无持仓' : '账户数据暂不可用'"
              border
              @row-dblclick="selectRowSymbol"
            >
              <el-table-column type="index" label="序号" align="center" width="60">
                <template #default="scope">{{ scope.$index + 1 }}</template>
              </el-table-column>
              <el-table-column prop="symbol" label="交易对" min-width="120" />
              <el-table-column label="方向" width="80" align="center">
                <template #default="scope"><dict-tag :options="quant_position_direction" :value="directionCode(scope.row)" /></template>
              </el-table-column>
              <el-table-column label="数量 / 名义价值 U" min-width="150" align="center">
                <template #default="scope">
                  {{ format(scope.row.quantity) }} / {{ formatFixed(scope.row.notional, 2) }}
                </template>
              </el-table-column>
              <el-table-column label="开仓均价" min-width="100" align="center">
                <template #default="scope">{{ formatQuantPrice(scope.row.symbol, scope.row.entryPrice) }}</template>
              </el-table-column>
              <el-table-column label="标记价" min-width="100" align="center">
                <template #default="scope">{{ formatQuantPrice(scope.row.symbol, scope.row.markPrice) }}</template>
              </el-table-column>
              <el-table-column label="未实现盈亏" min-width="100" align="center">
                <template #default="scope"><strong>{{ formatFixed(scope.row.unrealizedPnl, 3) }}</strong></template>
              </el-table-column>
              <el-table-column label="回报率" min-width="100" align="center">
                <template #default="scope">
                  {{ scope.row.returnRate === undefined ? '-' : `${formatFixed(scope.row.returnRate, 2)}%` }}
                </template>
              </el-table-column>
              <el-table-column label="标记价最大回报率" min-width="130" align="center">
                <template #default="scope">
                  {{
                    scope.row.maximumReturnRate === undefined ? (scope.row.ladder ? '待统计' : '-') :
                      `${formatFixed(scope.row.maximumReturnRate, 2)}%${scope.row.maximumReturnRateObservedOnly ? '（本次观察）' : ''}`
                  }}
                </template>
              </el-table-column>
              <el-table-column label="阶梯最高回报率" min-width="120" align="center">
                <template #default="scope">
                  {{
                    scope.row.ladderMaximumReturnRate === undefined
                      ? scope.row.ladder ? '待统计' : scope.row.ladderUnavailableLabel
                      : `${formatFixed(scope.row.ladderMaximumReturnRate, 2)}%`
                  }}
                </template>
              </el-table-column>
              <el-table-column label="当前阶梯" min-width="100" align="center">
                <template #default="scope">
                  {{ scope.row.highestStep === undefined ? scope.row.ladderUnavailableLabel : scope.row.highestStep > 0 ? `${scope.row.highestStep}阶` : '未达到' }}
                </template>
              </el-table-column>
              <el-table-column label="已确认阶梯" min-width="100" align="center">
                <template #default="scope">
                  {{ scope.row.confirmedProtectionStep === undefined ? scope.row.ladderUnavailableLabel : scope.row.confirmedProtectionStep > 0 ? `${scope.row.confirmedProtectionStep}阶` : '未确认' }}
                </template>
              </el-table-column>
              <el-table-column label="阶梯保护触发价" min-width="130" align="center" show-overflow-tooltip>
                <template #default="scope">
                  {{
                    scope.row.ladderTriggerPrice ? formatQuantPrice(scope.row.symbol, scope.row.ladderTriggerPrice)
                    : scope.row.ladder ? '未挂载' : scope.row.ladderUnavailableLabel
                  }}
                </template>
              </el-table-column>
              <el-table-column label="强平价" min-width="100" align="center">
                <template #default="scope">{{ formatQuantPrice(scope.row.symbol, scope.row.liquidationPrice) }}</template>
              </el-table-column>
              <el-table-column label="交易所止盈 / 止损" min-width="220" show-overflow-tooltip>
                <template #default="scope">
                  {{ protectionDisplay(scope.row, 'takeProfit') }} / {{ protectionDisplay(scope.row, 'stopLoss') }}
                </template>
              </el-table-column>
              <el-table-column label="操作" width="80" align="center">
                <template #default="scope">
                  <el-button v-hasPermi="['quant:position:close']" :disabled="!accountSnapshotAvailable" link type="danger" @click="close(scope.row)">平仓</el-button>
                </template>
              </el-table-column>
            </el-table>
          </el-tab-pane>
          <el-tab-pane label="当前委托" name="orders">
            <el-alert
              v-if="ordersError || protectionError"
              :title="[ordersError, protectionError].filter(Boolean).join('；')"
              type="error"
              :closable="false"
              show-icon
            />
            <el-table
              class="terminal-data-table"
              scrollbar-always-on
              :data="orderRows"
              :empty-text="protectionLoading ? '条件单加载中' : ordersError || protectionError || '暂无普通或条件委托'"
              border
              @row-dblclick="selectRowSymbol"
            >
              <el-table-column type="index" label="序号" align="center" width="80">
                <template #default="scope">{{ scope.$index + 1 }}</template>
              </el-table-column>
              <el-table-column prop="symbol" label="交易对" />
              <el-table-column prop="side" label="方向" />
              <el-table-column prop="type" label="类型" min-width="180" />
              <el-table-column prop="source" label="来源" />
              <el-table-column label="价格/触发价" min-width="100">
                <template #default="scope">{{ formatQuantPrice(scope.row.symbol, scope.row.price) }}</template>
              </el-table-column>
              <el-table-column label="数量">
                <template #default="scope">{{ format(scope.row.originalQuantity) }}</template>
              </el-table-column>
              <el-table-column prop="status" label="状态" />
              <el-table-column label="操作" width="110">
                <template #default="scope">
                  <el-button v-if="scope.row.kind === 'normal'" v-hasPermi="['quant:order:cancel']" link type="danger" @click="cancel(scope.row)">
                    撤单
                  </el-button>
                  <span v-else>条件单只读</span>
                </template>
              </el-table-column>
            </el-table>
          </el-tab-pane>
          <el-tab-pane label="成交记录" name="trades">
            <el-alert v-if="tradesError" :title="tradesError" type="error" :closable="false" show-icon />
            <el-button v-if="tradesError" link type="primary" @click="loadTrades">重试</el-button>
            <el-button v-if="tradePending" link type="primary" @click="loadTrades">有新成交，刷新列表</el-button>
            <el-table class="terminal-data-table" scrollbar-always-on v-loading="tradeLoading" :data="trades" :empty-text="tradesError || '暂无成交'" border>
              <el-table-column type="index" label="序号" align="center" width="80">
                <template #default="scope">{{ (tradeQuery.pageNum - 1) * tradeQuery.pageSize + scope.$index + 1 }}</template>
              </el-table-column>
              <el-table-column prop="symbol" label="交易对" min-width="100" />
              <el-table-column prop="side" label="方向" />
              <el-table-column label="数量">
                <template #default="scope">{{ format(scope.row.quantity) }}</template>
              </el-table-column>
              <el-table-column label="价格" min-width="100">
                <template #default="scope">{{ formatQuantPrice(scope.row.symbol, scope.row.price) }}</template>
              </el-table-column>
              <el-table-column label="已实现盈亏" min-width="120">
                <template #default="scope">{{ format(scope.row.realizedPnl) }}</template>
              </el-table-column>
              <el-table-column label="成交时间" min-width="160"><template #default="scope">{{ formatQuantTime(scope.row.tradeTime) }}</template></el-table-column>
            </el-table>
            <pagination
              v-show="tradeTotal > 0"
              v-model:page="tradeQuery.pageNum"
              v-model:limit="tradeQuery.pageSize"
              :total="tradeTotal"
              @pagination="loadTrades"
            />
          </el-tab-pane>
        </el-tabs>
      </el-card>
    </el-card>
      </div>
      <aside class="slope-panel" aria-label="实时斜率面板">
        <div class="slope-panel-header">
          <b>实时斜率</b>
          <el-button link type="primary" @click="hideSlopePanel">收起</el-button>
        </div>
        <el-select
          v-model="slopeStrategyId"
          class="slope-strategy-select"
          placeholder="选择策略"
          @change="openSlopePanel"
        >
          <el-option v-for="item in strategies" :key="item.id" :label="item.strategyName" :value="item.id" />
        </el-select>
        <div v-if="slopeLoadError || slopeSymbolErrors.length" class="slope-load-error">
          <span>{{ slopeLoadError || `交易对信息加载失败：${slopeSymbolErrors.join('、')}` }}</span>
          <el-button link type="primary" :disabled="slopeLoading" @click="openSlopePanel">重试</el-button>
        </div>
        <el-skeleton v-if="slopeLoading && !slopeRows.length" :rows="5" animated />
        <el-table
          v-else-if="slopeRows.length"
          :data="slopeRows"
          :row-class-name="slopeRowClassName"
          border
          stripe
          class="slope-table"
        >
          <el-table-column type="index" label="序号" align="center" width="55" />
          <el-table-column label="交易对" width="110" show-overflow-tooltip>
            <template #default="scope">
              <el-link type="primary" :underline="'never'" @click.stop="selectRowSymbol({ symbol: scope.row.symbol })">
                {{ scope.row.symbol }}
              </el-link>
            </template>
          </el-table-column>
          <!--<el-table-column prop="interval" label="周期" width="60" align="center" />-->
          <!--<el-table-column label="参考开盘价" min-width="110">
            <template #default="scope">{{ format(scope.row.referencePrice) }}</template>
          </el-table-column>-->
          <el-table-column label="当前价" min-width="90" show-overflow-tooltip>
            <template #default="scope">
              <span :class="{ 'slope-cached-value': isSlopeCached(scope.row as SlopeRow) }"
                    :title="isSlopeCached(scope.row as SlopeRow) ? '上次有效行情，等待实时更新' : undefined">{{ isSlopeFresh(scope.row as SlopeRow)
                ? formatQuantPrice(scope.row.symbol, scope.row.currentPrice)
                : isSlopeDisplayFallbackFresh(scope.row as SlopeRow)
                  ? formatQuantPrice(scope.row.symbol, scope.row.displayCurrentPrice)
                  : scope.row.lastDisplay ? formatQuantPrice(scope.row.symbol, scope.row.lastDisplay.price) : '-' }}</span>
              <!--<small v-if="isSlopeFresh(scope.row as SlopeRow)" class="slope-data-source">策略决策价</small>-->
            </template>
          </el-table-column>
          <!--<el-table-column label="斜率" min-width="95"><template #default="scope">{{ scope.row.slopePercent === undefined ? '-' : `${scope.row.slopePercent.toFixed(5)}%` }}</template></el-table-column>-->
          <el-table-column  :label="slopeIsMaCross ? '均线偏离率' : '角度'" min-width="110" align="center">
            <template #default="scope">
              <span v-if="slopeIsMaCross"
                     :class="{ 'slope-cached-value': !isMaCrossReadingFresh(scope.row as SlopeRow) }"
                     :title="maCrossReadingLabel(scope.row as SlopeRow)">{{ formatMaCrossRate(scope.row.maCrossReading?.deviationRate) }}
                 <span v-if="isMaCrossReadingFresh(scope.row as SlopeRow) && scope.row.maCrossMovement"
                       class="slope-ma-direction">{{ scope.row.maCrossMovement.direction === 'UP' ? '↑' : '↓' }}</span>
               </span>
               <span v-else :class="{ 'slope-cached-value': isSlopeCached(scope.row as SlopeRow) }"
                    :title="isSlopeCached(scope.row as SlopeRow) ? '上次有效行情，等待实时更新' : undefined">{{ isSlopeFresh(scope.row as SlopeRow) && scope.row.degrees !== undefined
                ? `${scope.row.degrees.toFixed(2)}°`
                : isSlopeDisplayFallbackFresh(scope.row as SlopeRow) && scope.row.displayDegrees !== undefined
                  ? `${scope.row.displayDegrees.toFixed(2)}°`
                  : scope.row.lastDisplay ? scope.row.lastDisplay.degrees.toFixed(2) + '°' : '-' }}</span>
              <!--<small v-if="isDisplaySlopeFresh(scope.row as SlopeRow)" class="slope-data-source">{{ scope.row.displaySource === 'MARK' ? 'MARK展示' : '成交/K线' }}</small>
              <small v-if="isSlopeFresh(scope.row as SlopeRow) && scope.row.degrees !== undefined" class="slope-decision-value">决策 {{ scope.row.degrees.toFixed(2) }}°</small>-->
              <span
                v-if="slopeMaDirection(scope.row as SlopeRow) === 'UP'"
                class="slope-ma-direction slope-ma-up"
              > ↑</span>
              <span
                v-else-if="slopeMaDirection(scope.row as SlopeRow) === 'DOWN'"
                class="slope-ma-direction slope-ma-down"
              > ↓</span>
              <el-tooltip :content="slopeStatus(scope.row as SlopeRow).label" placement="top">
                <el-icon
                  class="slope-status-icon"
                  :class="'slope-status-' + slopeStatus(scope.row as SlopeRow).kind"
                  role="img"
                  tabindex="0"
                  :aria-label="slopeStatus(scope.row as SlopeRow).label"
                >
                  <component :is="slopeStatusIcons[slopeStatus(scope.row as SlopeRow).kind]" />
                </el-icon>
              </el-tooltip>
            </template>
          </el-table-column>
          <!--<el-table-column label="状态" min-width="130" align="center">
            <template #default="scope">
              {{ slopeStatusText(scope.row as SlopeRow) }}
            </template>
          </el-table-column>-->
        </el-table>
        <el-empty v-else :description="slopeLoadError ? '加载失败，请重试' : '当前策略暂无交易对'" />
      </aside>
    </div>
    <el-button
      v-hasPermi="['quant:terminal:slope']"
      v-if="!slopePanelVisible"
      class="slope-floating-button"
      type="primary"
      circle
      @click="toggleSlopePanel"
      aria-label="打开实时斜率"
    >
      斜率
    </el-button>
  </div>
</template>

<script lang="ts" setup>
import { formatQuantDate, formatQuantLocalTime, formatQuantTime, getQuantTimeZone, setQuantServerTimeZone, setQuantTimeZone } from '@/utils/quant-time';
import { ref, reactive, computed, watch, onMounted, onActivated, onDeactivated, onBeforeUnmount, nextTick, shallowRef, toRefs } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { CircleCheckFilled, View, WarningFilled, Clock, CircleCloseFilled } from '@element-plus/icons-vue';
import { init, dispose, type Chart, type KLineData } from 'klinecharts';
import { getToken, removeToken } from '@/utils/auth';
import { useDict } from '@/utils/dict';
import { selectDictLabel } from '@/utils/ruoyi';
import { cacheQuantSymbolTickSize, ensureQuantSymbolTickSizes, formatQuantPrice, priceScaleFromTickSize } from '../components/price-format';
import { addDecimal, compareDecimal, displayDecimal, divideDecimal, multiplyDecimal } from '../components/ledger-display';

// Types
import type {
  AccountSnapshot, DailyAccountBaseline, CancelOrderForm, ClosePositionForm,
  CredentialVO, KlineSnapshot, OrderSnapshot, PositionSnapshot, ProtectionOrderSnapshot,
  PriceSnapshot, SymbolVO, StrategyInstanceVO, StrategyPositionStateVO,
  StrategySymbolBinding, StrategyVO, TradeRecord
} from '@/api/quant/types';

// APIs
import {
  listCredential, listStrategies, getAccountSnapshot, getDailyAccountBaseline, getTerminalDisplaySnapshot,
  listTerminalPositions, listOrders, listProtectionOrders, listTrades, listRealtimeKlines,
  listSymbol, getSymbol, listStrategyInstances, listStrategyPositionStates,
  listStrategySymbols, startStrategyInstance, stopStrategyInstance,
  cancelOrder, closePosition
} from '@/api/quant';

// Utils
import {
  accountTrade, accountStreamRetryDelay, parseBinanceAccountEvent, liveTradePage, protectionPrices, protectionPriceLines,
  updateProtectionOrders, replayProtectionSnapshot, createBalanceHydrator, createSnapshotFence, readTerminalPages, positionHydrationDue, mergeAccountPosition, mergePositionSnapshots, mergePositionSymbolSnapshot, needsPositionLadderHydration,
  positionSnapshotKey, mergeTrades, positionMetrics, positionMaximumReturnRate, positionObservationPeak, positionObservationPeakKey, seedPositionObservationPeaks, positionLadderMetrics, aggregateLivePositionPnl, aggregateSnapshotPositionPnl,
  terminalMarketSubscriptions, updateOrders, exactCloseQuantity, slopeTelemetrySource, slopeStatusPresentation,
  resumeKlineLimit, mergeResumedKlines, maCrossCandleOpen, maCrossWindow, maCrossReading, maCrossMovement, formatMaCrossRate, type MaCrossWindow, type MaCrossReading, type MaCrossMovement, type PositionEventChange
} from './terminal-data';

const { quant_kline_period, quant_indicator, quant_position_direction } = toRefs<any>(
  useDict('quant_kline_period', 'quant_indicator', 'quant_position_direction')
);

// ==================== 基础状态 ====================
const symbol = ref('BTCUSDT');
const interval = ref('15m');
const currentInterval = interval;
const strategyId = ref<string | number>();
const credentialId = ref<string | number>();
const indicatorConfig = {
  ma: {
    enabled: true,
    options: [5, 7, 15, 30, 60],
    defaultPeriods: [5, 7, 30]
  },
  ema: {
    enabled: false,
    options: [6, 12, 20],
    defaultPeriods: [6, 12]
  },
  boll: {
    enabled: true,
    calcParams: [20, 2]
  }
};
const maPeriodOptions = indicatorConfig.ma.options;
const maEnabled = ref(indicatorConfig.ma.enabled);
const maPeriods = ref<number[]>([...indicatorConfig.ma.defaultPeriods]);
const emaPeriodOptions = indicatorConfig.ema.options;
const emaEnabled = ref(indicatorConfig.ema.enabled);
const emaPeriods = ref<number[]>([...indicatorConfig.ema.defaultPeriods]);
const indicators = ref<string[]>(indicatorConfig.boll.enabled ? ['BOLL'] : []);
const activeTab = ref('positions');
const loading = ref(false);
const chartLoading = ref(false);
const streamStatus = ref('CONNECTING');
const accountSnapshotAvailable = ref(false);
const accountSyncPending = ref(false);
const cachedFunds = ref<{ pnl?: string; equity?: string; dailyReturn?: string; verifiedAt?: string }>();
const displayOnlySnapshot = shallowRef<import('@/api/quant/types').TerminalDisplaySnapshot>();
const now = ref(Date.now());

const dailyBaselineDay = ref('');
let dailyBaselineRefreshTimer: ReturnType<typeof setTimeout> | undefined;
let dailyBaselineRequest = 0;
const credentials = ref<CredentialVO[]>([]);
const credentialCatalogReady = ref(false);
let credentialCatalogRequest: Promise<boolean> | undefined;
let credentialRetryTimer: ReturnType<typeof setTimeout> | undefined;
let strategyCatalogReady = false;
let strategyCatalogRequest: Promise<void> | undefined;
const strategies = ref<StrategyVO[]>([]);
const account = ref<AccountSnapshot>();
const dailyAccountBaseline = ref<DailyAccountBaseline | null>();
const positions = ref<PositionSnapshot[]>([]);
const orders = ref<OrderSnapshot[]>([]);
const trades = ref<TradeRecord[]>([]);
const instances = ref<StrategyInstanceVO[]>([]);
const positionHistories = ref<StrategyPositionStateVO[]>([]);
const positionMarketMarks = ref(new Map<string, { price: string; receivedAt: number }>());
const positionReturnRatePeaks = ref(new Map<string, string>());
const klines = ref<KlineSnapshot[]>([]);
const price = ref<PriceSnapshot>();
const symbolInfo = ref<SymbolVO>();
const symbolOptions = ref<SymbolVO[]>([]);
const symbolLoading = ref(false);

const protectionOrders = ref<ProtectionOrderSnapshot[]>([]);
const protectionError = ref('');
const protectionLoaded = ref(false);
const protectionRechecking = ref(false);
let lastProtectionReadAt = 0;
const PROTECTION_RECHECK_MS = 60000;
let purposeRefreshTimer: ReturnType<typeof setTimeout> | undefined;
let lastPurposeRefresh = 0;
function requestProtectionPurpose(retryWhenUnclassified = true) {
  if (!terminalForeground || purposeRefreshTimer) return;
  const generation = dataGeneration;
  purposeRefreshTimer = setTimeout(async () => {
    purposeRefreshTimer = undefined;
    if (!terminalForeground || generation !== dataGeneration) return;
    if (protectionLoading.value) { lastPurposeRefresh = Date.now(); requestProtectionPurpose(retryWhenUnclassified); return; }
    lastPurposeRefresh = Date.now();
    await loadProtectionOrders(true);
    // The exchange event can beat the local intent commit. One bounded follow-up, never unbounded polling.
    if (retryWhenUnclassified && terminalForeground && generation === dataGeneration &&
        protectionOrders.value.some(order => !order.purpose && ['STOP', 'STOP_MARKET'].includes(order.type))) {
      requestProtectionPurpose(false);
    }
  }, Math.max(250, lastPurposeRefresh + 5000 - Date.now()));
}
function clearPurposeRefresh() {
  if (purposeRefreshTimer) clearTimeout(purposeRefreshTimer);
  purposeRefreshTimer = undefined;
  lastPurposeRefresh = 0;
}
const protectionLoading = ref(false);
const tradeQuery = reactive<PageQuery>({ pageNum: 1, pageSize: 5 });
const tradeTotal = ref(0);
const tradeLoading = ref(false);
const tradePending = ref(false);
const liveTrades = ref<TradeRecord[]>([]);

const ordersError = ref('');
const tradesError = ref('');

// ==================== 实时斜率面板状态 ====================
type SlopeRow = {
  symbol: string;
  interval: string;
  status: 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED' | 'ERROR';
  sequence?: number;
  instanceId?: string;
  currentPrice?: string;
  referencePrice?: string;
  slopePercent?: number;
  degrees?: number;
  entryAngleDegrees?: number;
  slopeReady?: boolean;
  slopeFreshForMillis?: number;
  slopeReceivedAtLocal?: number;
  ma5?: string;
  ma7?: string;
  maTrend?: 'UP' | 'DOWN' | 'FLAT';
  maReady?: boolean;
  maBlockReason?: string;
  maLastClosedKlineOpenTime?: string;
  maFreshForMillis?: number;
  maReceivedAtLocal?: number;
  displayCurrentPrice?: string;
  displayDegrees?: number;
  displayFreshForMillis?: number;
  displayReceivedAtLocal?: number;
  displaySource?: 'MARK' | 'TRADE_KLINE';
  dataSource?: 'RUNTIME' | 'MONITOR';
  slopeBlockReason?: string;
  lastDisplay?: { price: string; degrees: number };
  maCrossCandle?: number;
  maCrossWindow?: MaCrossWindow;
  maCrossReading?: MaCrossReading;
  maCrossLive?: boolean;
  maCrossMovement?: MaCrossMovement;
  maCrossRequest?: AbortController;
  maCrossRetryAt?: number;
};
const statusMap: Record<string, string> = { CONNECTING: '连接中', CONNECTED: '已连接', DISCONNECTED: '已断开', ERROR: '异常' };
const statusText = (status: string) => statusMap[status] ?? '未知';
const slopePanelVisible = ref(false);
const slopeLoading = ref(false);
const slopeStrategyId = ref<string | number>();
const slopeIsMaCross = computed(() => strategies.value.some(item => String(item.id) === String(slopeStrategyId.value) && item.pluginCode === 'ma_cross_step'));
const slopeRows = ref<SlopeRow[]>([]);
const slopeRowsByMarket = computed(() => {
  const index = new Map<string, SlopeRow>();
  for (const row of slopeRows.value) {
    const key = `${row.symbol}:${row.interval}`;
    if (!index.has(key)) index.set(key, row);
  }
  return index;
});
const slopeLoadError = ref('');
const slopeSymbolErrors = ref<string[]>([]);
const strategyInstanceToggling = ref(new Set<string>());

// ==================== SSE 与并发控制 ====================
type SseConnection = { close: () => void };
let marketStreams: SseConnection[] = [];
let accountStream: SseConnection | undefined;
let marketStreamKey = '';
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let accountRetryTimer: ReturnType<typeof setTimeout> | undefined;
let accountRetryCount = 0;
let dataRequestController: AbortController | undefined;
let terminalActive = false;
let terminalForeground = false;
let loadedAccountKey: string | undefined;
let symbolSearchController: AbortController | undefined;
let symbolSwitchController: AbortController | undefined;
let slopeStreams: SseConnection[] = [];
let slopeStreamGeneration = 0;
const slopeStreamRetries = new Map<number, ReturnType<typeof setTimeout>>();
let slopeLoadController: AbortController | undefined;

let dataGeneration = 0;
let symbolRequest = 0;
let tradeRequest = 0;
let ordersRequest = 0;
let ordersRevision = 0;
let protectionRequest = 0;
let refreshRequest = 0;
let accountDataRequest = 0;
let accountRefreshPending = false;
let ordersLoaded = false;
let ordersLoading = false;
let tradesLoaded = false;
let chartDataSymbol = symbol.value;
let chartDataInterval = interval.value;
let accountRevision = 0;
let positionRevision = 0;
let positionSnapshotRequest = 0;
const positionReads = createSnapshotFence();
const accountReads = createSnapshotFence();
const instanceReads = createSnapshotFence();
let protectionRevision = 0;
let symbolSearchGeneration = 0;
let slopeLoadGeneration = 0;
const positionEventChanges = new Map<string, PositionEventChange>();
const lastAccountEvents = new Map<string, number>();
const lastOrderEvents = new Map<string, number>();
const lastProtectionEvents = new Map<string, number>();
const protectionChanges = new Map<string, { revision: number; row?: ProtectionOrderSnapshot }>();

// ==================== 图表实例 ====================
const chartRef = ref<HTMLElement>();
const chart = shallowRef<Chart>();
let resizeObserver: ResizeObserver | undefined;
let updateChartBar: ((data: KLineData) => void) | undefined;
const overlayIds = new Map<string, string>();
// 控制右侧留白，只在初始化或切换品种/周期时应用一次
let initialRightGapApplied = false;

// 图表视口快照
type ViewportSnapshot = { isRightEdge: boolean; visibleRange?: { from: number; to: number }; barSpace?: number };
let viewportSnapshot: ViewportSnapshot = { isRightEdge: true };

// ==================== 工具函数 ====================
const shanghaiDateKey = (timestamp: number) => formatQuantDate(timestamp);
function scheduleDailyBaselineRetry(id: string | number, day: string, generation: number) {
  if (dailyBaselineRefreshTimer) clearTimeout(dailyBaselineRefreshTimer);
  dailyBaselineRefreshTimer = setTimeout(() => {
    void refreshDailyBaseline(id, day, generation);
  }, 30000);
}

async function refreshDailyBaseline(id: string | number, day: string, generation: number) {
  const request = ++dailyBaselineRequest;
  try {
    const response = await getDailyAccountBaseline(id);
    if (
      request !== dailyBaselineRequest ||
      generation !== dataGeneration ||
      String(credentialId.value) !== String(id) ||
      dailyBaselineDay.value !== day ||
      shanghaiDateKey(now.value) !== day
    ) return;
    dailyAccountBaseline.value = response.data;
    if (!response.data) scheduleDailyBaselineRetry(id, day, generation);
  } catch {
    if (
      request === dailyBaselineRequest &&
      generation === dataGeneration &&
      String(credentialId.value) === String(id) &&
      dailyBaselineDay.value === day &&
      shanghaiDateKey(now.value) === day
    ) scheduleDailyBaselineRetry(id, day, generation);
  }
}
const format = (v: unknown) => displayDecimal(v);
const formatFixed = (v: unknown, digits: number) => displayDecimal(v, digits);
const idempotency = () => `terminal:${Date.now()}:${Math.random().toString(36).slice(2)}`;
const toChart = (rows: KlineSnapshot[]): KLineData[] =>
  rows.map(x => ({ timestamp: new Date(x.openTime).getTime(), open: +x.open, high: +x.high, low: +x.low, close: +x.close, volume: +x.volume }));
const period = () => {
  const m = /^(\d+)([smhdwM])$/.exec(interval.value);
  const map: any = { s: 'second', m: 'minute', h: 'hour', d: 'day', w: 'week', M: 'month' };
  return { type: map[m?.[2]] || 'minute', span: +(m?.[1] || 15) };
};
const queryError = (error: any, fallback: string) => typeof error === 'string' ? error : error?.msg || error?.message || fallback;


// ==================== 计算属性 ====================
const indicatorOptions = computed(() => quant_indicator.value || []);
const otherIndicatorOptions = computed(() => indicatorOptions.value.filter((item: any) => !['MA', 'EMA'].includes(item.value)));
const indicatorNames = computed<Record<string, string>>(() => Object.fromEntries(indicatorOptions.value.map((item: any) => [item.value, item.label])));

const freshUnrealizedPnl = computed(() =>
  accountSnapshotAvailable.value
    ? aggregateLivePositionPnl(positions.value, positionMarketMarks.value, now.value)
    : undefined
);
const lastValidUnrealizedPnl = ref<string>();
watch(freshUnrealizedPnl, value => {
  if (value !== undefined) lastValidUnrealizedPnl.value = value;
});
watch(
  () => positions.value.map(item => `${item.symbol}:${item.side}:${item.quantity}:${item.entryPrice}`).join('|'),
  () => {
    lastValidUnrealizedPnl.value = undefined;
  },
  { flush: 'sync' }
);
// A browser observation cannot survive a lost account stream, an account switch,
// a disappeared row, or a quantity/entry/ownership transition without a cycle identity.
watch(
  () => [accountSnapshotAvailable.value, credentialId.value, ...positions.value.map(item => positionObservationPeakKey(credentialId.value, item))],
  () => {
    positionReturnRatePeaks.value = accountSnapshotAvailable.value
      ? seedPositionObservationPeaks(positionReturnRatePeaks.value, credentialId.value, positions.value)
      : new Map();
  },
  { flush: 'sync' }
);
watch(accountSnapshotAvailable, available => {
  if (!available) {
    lastValidUnrealizedPnl.value = undefined;
  }
  else {
    accountSyncPending.value = false;
    cachedFunds.value = undefined;
    displayOnlySnapshot.value = undefined;
  }
});
const snapshotUnrealizedPnl = computed(() =>
  accountSnapshotAvailable.value ? aggregateSnapshotPositionPnl(positions.value) : undefined
);
const currentUnrealizedPnl = computed(() =>
  accountSnapshotAvailable.value
    ? (freshUnrealizedPnl.value ?? lastValidUnrealizedPnl.value ?? snapshotUnrealizedPnl.value)
    : undefined
);
const unrealizedPnlStale = computed(() =>
  accountSnapshotAvailable.value && freshUnrealizedPnl.value === undefined && currentUnrealizedPnl.value !== undefined
);
const currentAccountEquity = computed(() => {
  const walletBalance = account.value?.walletBalance;
  if (walletBalance === undefined || currentUnrealizedPnl.value === undefined) return undefined;
  return addDecimal(walletBalance, currentUnrealizedPnl.value);
});
const dailyReturnRate = computed(() => {
  const baseline = dailyAccountBaseline.value?.equity;
  if (compareDecimal(baseline, '0') !== 1 || currentAccountEquity.value === undefined) return undefined;
  const change = addDecimal(currentAccountEquity.value, `-${baseline}`);
  const ratio = change === undefined ? undefined : divideDecimal(change, baseline);
  return ratio === undefined ? undefined : multiplyDecimal(ratio, '100');
});
// The preview stays separate from the live account and position stores.
const displayAccount = computed(() => !accountSnapshotAvailable.value && displayOnlySnapshot.value ? displayOnlySnapshot.value.account : account.value);
// Display-only cache; never used by position close validation or risk calculations.
const displayUnrealizedPnl = computed(() => accountSnapshotAvailable.value ? currentUnrealizedPnl.value : cachedFunds.value?.pnl);
const displayAccountEquity = computed(() => accountSnapshotAvailable.value ? currentAccountEquity.value : cachedFunds.value?.equity);
const displayDailyReturnRate = computed(() => accountSnapshotAvailable.value ? dailyReturnRate.value : cachedFunds.value?.dailyReturn);
const dailyBaselineObservedAt = computed(() => {
  const observedAt = dailyAccountBaseline.value?.observedAt;
  return observedAt ? formatQuantTime(observedAt) : undefined;
});
const visibleInstances = computed(() =>
  instances.value.filter(item => !strategyId.value || String(item.strategyId) === String(strategyId.value))
);

const candleCountdown = computed(() => {
  const match = /^(\d+)([smhdwM])$/.exec(interval.value);
  if (!match) return '--:--';
  const unitSeconds: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400, w: 604800, M: 2592000 };
  const total = Number(match[1]) * unitSeconds[match[2]];
  const remain = Math.max(0, total - (Math.floor(now.value / 1000) % total));
  return `${String(Math.floor(remain / 60)).padStart(2, '0')}:${String(remain % 60).padStart(2, '0')}`;
});

const buildPositionRows = (rows: PositionSnapshot[], live: boolean) =>
  rows.map(item => {
    const metrics = positionMetrics(item, !live ? undefined : (positionMarketMarks.value.get(item.symbol)?.receivedAt || 0) > now.value - 3000
      ? positionMarketMarks.value.get(item.symbol)?.price
      : item.symbol === symbol.value && streamStatus.value === 'CONNECTED' ? price.value?.markPrice : undefined
    );
    const peakKey = positionObservationPeakKey(credentialId.value, item);
    const observedPeak = live && peakKey !== undefined ? positionReturnRatePeaks.value.get(peakKey) : undefined;
    const returnRatePeak = positionObservationPeak(metrics.returnRate, observedPeak);
    const ladder = positionLadderMetrics(item);
    return {
      ...metrics,
      maximumReturnRate: positionMaximumReturnRate(item, credentialId.value, live ? positionHistories.value : [], returnRatePeak),
      maximumReturnRateObservedOnly: !item.ladder?.positionId || !item.ladder.cycleKey,
      ladderMaximumReturnRate: ladder.maximumReturnRate,
      highestStep: ladder.highestStep,
      confirmedProtectionStep: ladder.confirmedProtectionStep,
      ladderTriggerPrice: ladder.triggerPrice,
      ladderUnavailableLabel: item.ladder === null ? '归属未确认' : '待同步'
    };
  });
const positionRows = computed(() => buildPositionRows(positions.value, true));
const displayPositionRows = computed(() => !accountSnapshotAvailable.value && displayOnlySnapshot.value
  ? buildPositionRows(displayOnlySnapshot.value.positions, false) : positionRows.value);

const chartProtectionLines = computed(() => (protectionLoaded.value || protectionRechecking.value) && !protectionError.value
  ? protectionPriceLines(positions.value, protectionOrders.value, symbol.value) : []);

const orderRows = computed(() => [
  ...orders.value.map(row => ({ ...row, kind: 'normal', source: '普通订单' })),
  ...protectionOrders.value.map(row => ({
    symbol: row.symbol, side: row.side, type: row.type, status: row.status,
    orderId: row.algoId, clientOrderId: row.clientAlgoId, price: row.triggerPrice,
    originalQuantity: row.closePosition ? '全部持仓' : row.quantity,
    executedQuantity: row.executedQuantity || '0', updateTime: row.updateTime, kind: 'algo',
    source: protectionLoaded.value && !protectionRechecking.value && !protectionError.value ? '条件单' : '条件单（待核实）'
  }))
]);

const protectionDisplay = (row: unknown, kind: 'takeProfit' | 'stopLoss') => {
  const position = row as PositionSnapshot;
  const prices = protectionPrices(position, protectionOrders.value);
  const labels = prices[kind].map(value => formatQuantPrice(position.symbol, value));
  // A raw STOP_MARKET is a real order, but not necessarily a strategy hard stop.
  if (kind === 'takeProfit' && prices.unclassified?.length) {
    labels.push('用途待核实：' + prices.unclassified.map(value => formatQuantPrice(position.symbol, value)).join('、'));
  }
  if (protectionError.value || protectionRechecking.value) return labels.length ? `${labels.join('、')}（上次确认）` : '待核实';
  if (!protectionLoaded.value) return '加载中';
  return labels.join('、') || '未挂载';
};

const directionCode = (item: { side?: string; quantity?: string | number }) => {
  const short = item.side === 'SHORT' || (item.side === 'BOTH' && compareDecimal(item.quantity, '0') === -1);
  return short ? 'SHORT' : 'LONG';
};
const directionLabel = (item: { side?: string; quantity?: string | number }) => selectDictLabel(quant_position_direction.value, directionCode(item)) || '方向未知';

// ==================== 图表核心逻辑 ====================
function captureChartViewport() {
  if (!chart.value || !chartRef.value || chartRef.value.clientWidth <= 0) return;
  try {
    const c = chart.value as any;
    const range = c.getVisibleRange?.();
    const barSpace = c.getBarSpace?.();
    viewportSnapshot = {
      isRightEdge: range ? range.to >= klines.value.length - 1 : true,
      visibleRange: range,
      barSpace: typeof barSpace === 'number' ? barSpace : barSpace?.bar
    };
  } catch {}
}

function restoreChartViewport() {
  if (!chart.value || !chartRef.value || chartRef.value.clientWidth <= 0) return;
  const c = chart.value as any;
  try {
    if (viewportSnapshot.barSpace !== undefined && c.setBarSpace) c.setBarSpace(viewportSnapshot.barSpace);
    if (!viewportSnapshot.isRightEdge && viewportSnapshot.visibleRange) {
      if (c.setVisibleRange) c.setVisibleRange(viewportSnapshot.visibleRange);
    } else {
      if (c.scrollToDataIndex && klines.value.length > 0) c.scrollToDataIndex(klines.value.length - 1);
      // 👇 补上右侧留白，防止 scrollTo 贴边
      const rightGap = Math.max(0, chartRef.value.clientWidth / 2);
      if (c.setOffsetRightDistance) c.setOffsetRightDistance(rightGap);
    }
  } catch {}
}

function resizeChart() {
  if (!chart.value || !chartRef.value || chartRef.value.clientWidth <= 0) return;
  chart.value.resize();
}

function renderChart() {
  if (!chart.value) return;
  chart.value.resetData();
  chart.value.setDataLoader({
    getBars: ({ type, callback }) => callback(type === 'init' ? toChart(klines.value) : [], false),
    subscribeBar: ({ callback }) => { updateChartBar = callback; },
    unsubscribeBar: () => { updateChartBar = undefined; }
  });
  const chartPriceScale = priceScaleFromTickSize(symbolInfo.value?.priceTickSize);
  chart.value.setSymbol({
    ticker: symbol.value,
    ...(chartPriceScale === undefined ? {} : { pricePrecision: chartPriceScale }),
    volumePrecision: symbolInfo.value?.quantityPrecision ?? 8
  });
  chart.value.setPeriod(period());

  // 修复左侧无法拖动的问题，给予足够的左侧缓冲
  chart.value.setMaxOffsetLeftDistance(2000);
  chart.value.setLeftMinVisibleBarCount(30);
  chart.value.setLocale('zh-CN');

  renderIndicators();

  // 👇 新增这一行：应用 1/3 的右侧留白
  applyInitialChartRightGap();

  if (chartRef.value && chartRef.value.clientWidth > 0) chart.value.resize();

  // 延迟恢复，确保图表内部初始布局完成
  setTimeout(() => { if (chart.value) restoreChartViewport(); }, 50);
}

function renderIndicator(name: string) {
  if (!chart.value) return;
  chart.value.removeIndicator({ name });
  if (name === 'MA') {
    if (maEnabled.value && maPeriods.value.length) {
      chart.value.createIndicator({
        name: 'MA',
        calcParams: [...maPeriods.value],
        paneId: 'candle_pane',
        shortName: 'MA'
      }, true);
    }
    return;
  }
  if (name === 'EMA') {
    if (emaEnabled.value && emaPeriods.value.length) {
      chart.value.createIndicator({
        name: 'EMA',
        calcParams: [...emaPeriods.value],
        paneId: 'candle_pane',
        shortName: 'EMA'
      }, true);
    }
    return;
  }
  if (!indicators.value.includes(name)) return;
  const mainIndicator = name === 'BOLL';
  chart.value.createIndicator(
    {
      name,
      ...(mainIndicator ? { paneId: 'candle_pane' } : {}),
      ...(name === 'BOLL' ? { calcParams: [...indicatorConfig.boll.calcParams] } : {}),
      shortName: indicatorNames.value[name] || name
    },
    mainIndicator
  );
}

function renderIndicators() {
  if (!chart.value) return;
  chart.value.removeIndicator();
  if (maEnabled.value && maPeriods.value.length) {
    chart.value.createIndicator({
      name: 'MA',
      calcParams: [...maPeriods.value],
      paneId: 'candle_pane',
      shortName: 'MA'
    }, true);
  }
  if (emaEnabled.value && emaPeriods.value.length) {
    chart.value.createIndicator({
      name: 'EMA',
      calcParams: [...emaPeriods.value],
      paneId: 'candle_pane',
      shortName: 'EMA'
    }, true);
  }
  for (const name of indicators.value) {
    const mainIndicator = ['EMA', 'BOLL'].includes(name);
    chart.value.createIndicator(
      {
        name,
        ...(mainIndicator ? { paneId: 'candle_pane' } : {}),
        ...(name === 'BOLL' ? { calcParams: [...indicatorConfig.boll.calcParams] } : {}),
        shortName: indicatorNames.value[name] || name
      },
      mainIndicator
    );
  }
}

function renderOverlays() {
  if (!chart.value) return;
  // klinecharts overlay coordinates require number; conversions below are display-only and never feed trading validation.
  const currentPositions = positionRows.value.filter(item => item.symbol === symbol.value);
  const currentOrders = orders.value.filter(item => item.symbol === symbol.value && compareDecimal(item.price, '0') === 1);
  const lines = [
    ...currentPositions.flatMap(item => [
      { key: `position:${item.symbol}:${item.side}:entry`, value: Number(item.entryPrice), color: '#409eff' },
      { key: `position:${item.symbol}:${item.side}:liquidation`, value: Number(item.liquidationPrice), color: '#f56c6c' }
    ]),
    ...chartProtectionLines.value.map(line => ({
      key: `protection:${line.kind}:${line.value}`,
      value: line.value,
      color: line.kind === 'takeProfit' ? '#67c23a' : '#e6a23c'
    })),
    ...currentOrders.map(item => ({
      key: `order:${item.symbol}:${item.orderId}`,
      value: Number(item.price),
      color: '#909399'
    }))
  ].filter(item => Number.isFinite(item.value) && item.value > 0);
  const activeKeys = new Set(lines.map(line => line.key));
  for (const [key, id] of overlayIds) {
    if (!activeKeys.has(key)) {
      chart.value.removeOverlay({ id });
      overlayIds.delete(key);
    }
  }
  for (const line of lines) {
    const overlay = {
      points: [{ value: line.value }],
      styles: { line: { color: line.color } }
    };
    const id = overlayIds.get(line.key);
    if (id) {
      chart.value.overrideOverlay({ id, ...overlay });
    } else {
      const createdId = chart.value.createOverlay({ name: 'priceLine', ...overlay });
      if (typeof createdId === 'string') overlayIds.set(line.key, createdId);
    }
  }
}

function toggleMaPeriod(value: number) {
  maPeriods.value = maPeriods.value.includes(value)
    ? maPeriods.value.filter(period => period !== value)
    : [...maPeriods.value, value].toSorted((a, b) => a - b);
  maEnabled.value = maPeriods.value.length > 0;
  renderIndicator('MA');
}

function toggleEmaPeriod(value: number) {
  emaPeriods.value = emaPeriods.value.includes(value)
    ? emaPeriods.value.filter(period => period !== value)
    : [...emaPeriods.value, value].toSorted((a, b) => a - b);
  emaEnabled.value = emaPeriods.value.length > 0;
  renderIndicator('EMA');
}

function toggleIndicator(value: string) {
  indicators.value = indicators.value.includes(value)
    ? indicators.value.filter(item => item !== value)
    : [...indicators.value, value];
  renderIndicator(value);
}

// ==================== 数据加载与处理逻辑 ====================
async function refreshPositionHistories() {
  const id = credentialId.value;
  if (!terminalForeground || !id) return;
  const generation = dataGeneration;
  if (positionHistoryRefreshing) {
    positionHistoryRefreshPending = true;
    return;
  }
  positionHistoryRefreshing = true;
  try {
    const signal = dataRequestController?.signal;
    const rows = await readTerminalPages(pageNum => listStrategyPositionStates({ pageNum, pageSize: 100, credentialId: id }, signal), signal);
    if (generation === dataGeneration && !signal?.aborted && String(credentialId.value) === String(id))
      positionHistories.value = mergePositionHistories(rows);
  } catch {
    // Keep the last confirmed peak values visible if the history refresh temporarily fails.
  } finally {
    positionHistoryRefreshing = false;
    if (positionHistoryRefreshPending) {
      positionHistoryRefreshPending = false;
      void refreshPositionHistories();
    }
  }
}

let positionHistoryRefreshing = false;
let positionHistoryRefreshPending = false;
let hydrationTimer: ReturnType<typeof setTimeout> | undefined;
let hydrationRunning = false;
let hydrationUrgent = false;
let hydrationTimerDue = 0;
let hydrationUrgentStartedAt = 0;
let hydrationBalanceNeeded = false;
let hydrationPending = false;
let hydrationPositionRevisionFloor = Number.MAX_SAFE_INTEGER;
let hydrationLastStartedAt = 0;
const HYDRATION_MIN_INTERVAL_MS = 5000;
const hydrationBalance = createBalanceHydrator(HYDRATION_MIN_INTERVAL_MS);
let positionDeferredRetryTimer: ReturnType<typeof setTimeout> | undefined;
let positionDeferredRetryCount = 0;

function scheduleDeferredPositionRetry(error: unknown) {
  if (!terminalForeground) return;
  const response = (error as { response?: { status?: number; headers?: Record<string, unknown> } })?.response;
  if (response?.status !== 503 || positionDeferredRetryCount >= 5 || positionDeferredRetryTimer) return;
  const headers = response.headers;
  const rawRetryAfter = headers?.['retry-after'] ?? headers?.['Retry-After'];
  const retryAfterSeconds = Number(rawRetryAfter);
  const delay = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
    ? Math.min(retryAfterSeconds * 1000, 2_147_000_000)
    : Math.min(1000 * 2 ** positionDeferredRetryCount, 30_000);
  positionDeferredRetryCount++;
  positionDeferredRetryTimer = setTimeout(() => {
    positionDeferredRetryTimer = undefined;
    void refreshPositionsAfterAccountReconnect();
  }, delay);
}

function clearDeferredPositionRetry() {
  if (positionDeferredRetryTimer) clearTimeout(positionDeferredRetryTimer);
  positionDeferredRetryTimer = undefined;
  positionDeferredRetryCount = 0;
}

const mergeDecimalPeak = (previous: string | undefined, incoming: string | undefined, lowest = false) => {
  const previousValid = compareDecimal(previous, previous) !== undefined;
  const incomingValid = compareDecimal(incoming, incoming) !== undefined;
  if (!previousValid) return incomingValid ? incoming : undefined;
  if (!incomingValid) return previous;
  const comparison = compareDecimal(previous, incoming)!;
  return (lowest ? comparison <= 0 : comparison >= 0) ? previous : incoming;
};

function mergePositionHistories(rows: StrategyPositionStateVO[]) {
  const previous = new Map(
    positionHistories.value.map(item => [
      `${item.instanceId}:${item.positionCycleKey || item.positionId || item.id}`,
      item
    ])
  );
  return rows.map(item => {
    const old = previous.get(`${item.instanceId}:${item.positionCycleKey || item.positionId || item.id}`);
    if (!old) return item;
    const short = String(item.direction || old.direction).toUpperCase() === 'SHORT';
    const field = short ? 'lowestPriceSinceEntry' : 'highestPriceSinceEntry';
    const oldHighestStep = Number(old.highestStep);
    const newHighestStep = Number(item.highestStep);
    const oldConfirmedStep = Number(old.confirmedProtectionStep);
    const newConfirmedStep = Number(item.confirmedProtectionStep);
    return {
      ...item,
      [field]: mergeDecimalPeak(old[field], item[field], short),
      maximumReturnRate: mergeDecimalPeak(old.maximumReturnRate, item.maximumReturnRate),
      ladderMaximumReturnRate: mergeDecimalPeak(old.ladderMaximumReturnRate, item.ladderMaximumReturnRate),
      highestStep: Number.isFinite(oldHighestStep) && Number.isFinite(newHighestStep)
        ? Math.max(oldHighestStep, newHighestStep)
        : Number.isFinite(oldHighestStep) ? old.highestStep : item.highestStep,
      confirmedProtectionStep: Number.isFinite(oldConfirmedStep) && Number.isFinite(newConfirmedStep)
        ? Math.max(oldConfirmedStep, newConfirmedStep)
        : Number.isFinite(oldConfirmedStep) ? old.confirmedProtectionStep : item.confirmedProtectionStep,
      frozenLeverage: item.frozenLeverage ?? old.frozenLeverage
    };
  });
}

function applyPositionPerformanceEvent(event: any) {
  if (event.type === 'CONNECTED') {
    void refreshPositionHistories();
    return;
  }
  if (String(event.credentialId) !== String(credentialId.value)) return;
  const index = positionHistories.value.findIndex(
    item =>
      String(item.instanceId) === String(event.instanceId) &&
      String(item.positionCycleKey || '') === String(event.positionCycleKey || '')
  );
  const old = index >= 0 ? positionHistories.value[index] : undefined;
  if (old?.updatedAt && event.updatedAt && String(old.updatedAt) > String(event.updatedAt)) return;
  const short = String(event.direction || old?.direction).toUpperCase() === 'SHORT';
  const field = short ? 'lowestPriceSinceEntry' : 'highestPriceSinceEntry';
  const peak = mergeDecimalPeak(old?.[field], event[field], short);
  const row: StrategyPositionStateVO = { ...(old || ({} as StrategyPositionStateVO)), ...event, [field]: peak };
  const maximumReturnRate = mergeDecimalPeak(old?.maximumReturnRate, event.maximumReturnRate);
  if (maximumReturnRate !== undefined) row.maximumReturnRate = maximumReturnRate;
  for (const field of ['highestStep', 'confirmedProtectionStep'] as const) {
    const oldStep = Number(old?.[field]);
    const incomingStep = Number(event[field]);
    if (Number.isFinite(oldStep) || Number.isFinite(incomingStep)) {
      row[field] = Number.isFinite(oldStep) && Number.isFinite(incomingStep)
        ? Math.max(oldStep, incomingStep)
        : Number.isFinite(incomingStep) ? incomingStep : oldStep;
    }
  }
  const ladderMaximumReturnRate = mergeDecimalPeak(old?.ladderMaximumReturnRate, event.ladderMaximumReturnRate);
  if (ladderMaximumReturnRate !== undefined) row.ladderMaximumReturnRate = ladderMaximumReturnRate;
  row.frozenLeverage = event.frozenLeverage ?? old?.frozenLeverage;
  if (index >= 0) positionHistories.value.splice(index, 1, row);
  else positionHistories.value = [...positionHistories.value, row];
  // Published strategy facts can arrive after the first post-fill position snapshot.
  // Re-read the terminal projection on lifecycle/step changes; never use the event as the projection.
  if (event.positionCycleKey && (!old || row.highestStep !== old.highestStep ||
      row.confirmedProtectionStep !== old.confirmedProtectionStep) &&
      positions.value.some(position => position.symbol === event.symbol)) {
    scheduleAccountHydration(positionRevision, true, true);
  }
}

function closeMarketStream() {
  marketStreams.forEach(connection => connection.close());
  marketStreams = [];
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = undefined;
}

// Hydrate fields absent from ACCOUNT_UPDATE after a position changes; coalesce bursts without REST polling.
function scheduleAccountHydration(positionRevisionBeforeEvent = positionRevision, retryLadderMerge = true, urgent = false) {
  if (!terminalForeground) return;
  hydrationPositionRevisionFloor = Math.min(hydrationPositionRevisionFloor, positionRevisionBeforeEvent);
  hydrationPending = true;
  hydrationUrgent ||= urgent;
  hydrationBalanceNeeded ||= !urgent;
  armAccountHydration(retryLadderMerge);
}

function readHydrationBalance(id: string | number, generation: number, signal?: AbortSignal) {
  const revision = accountRevision;
  const read = accountReads.begin();
  hydrationBalance.read(() => getAccountSnapshot(id, signal),
    () => generation === dataGeneration && revision === accountRevision && !signal?.aborted && terminalForeground,
    response => { if (accountReads.accept(read)) account.value = response.data; }, Date.now());
}

function armAccountHydration(retryLadderMerge: boolean) {
  if (hydrationRunning || !terminalForeground || !hydrationPending) return;
  const now = Date.now();
  // Coalesce ordinary account updates at 5 s. Verified step/protection changes wake the position lane sooner.
  const due = positionHydrationDue(hydrationUrgent, now, hydrationLastStartedAt, hydrationUrgentStartedAt, HYDRATION_MIN_INTERVAL_MS);
  if (hydrationTimer && hydrationTimerDue <= due) return;
  if (hydrationTimer) clearTimeout(hydrationTimer);
  hydrationTimerDue = due;
  hydrationTimer = setTimeout(async () => {
    hydrationTimer = undefined;
    const id = credentialId.value;
    if (!id || !terminalForeground) return;
    const generation = dataGeneration;
    const signal = dataRequestController?.signal;
    hydrationLastStartedAt = Date.now();
    if (hydrationUrgent) hydrationUrgentStartedAt = hydrationLastStartedAt;
    if (hydrationBalanceNeeded) readHydrationBalance(id, generation, signal);
    hydrationUrgent = false;
    hydrationBalanceNeeded = false;
    const snapshotPositionRevision = hydrationPositionRevisionFloor === Number.MAX_SAFE_INTEGER ? positionRevision : hydrationPositionRevisionFloor;
    hydrationPositionRevisionFloor = Number.MAX_SAFE_INTEGER;
    hydrationPending = false;
    hydrationRunning = true;
    let verifyLadderAgain = false;
    const read = positionReads.begin();
    try {
      const result = await listTerminalPositions(id, undefined, signal);
      if (generation !== dataGeneration || signal?.aborted || !terminalForeground || !positionReads.accept(read)) return;
      clearDeferredPositionRetry();
      const snapshot = result.data || [];
      positions.value = mergePositionSnapshots(snapshot, positionEventChanges, snapshotPositionRevision);
      verifyLadderAgain = retryLadderMerge && needsPositionLadderHydration(snapshot, positions.value);
      accountSnapshotAvailable.value = true;
      renderOverlays();
    } catch (error) {
      if (generation === dataGeneration && !signal?.aborted && terminalForeground && positionReads.eligible(read)) scheduleDeferredPositionRetry(error);
    } finally {
      hydrationRunning = false;
      if (generation === dataGeneration && verifyLadderAgain) hydrationPending = true;
      // Do not erase urgent events received during this read or promote a stale account's retry.
      if (hydrationPending) armAccountHydration(!verifyLadderAgain);
    }
  }, Math.max(0, due - now));
}

async function loadTrades(background: unknown = false) {
  const id = credentialId.value;
  if (!id) return;
  const generation = dataGeneration;
  const requestId = ++tradeRequest;
  const query = { ...tradeQuery };
  tradeLoading.value = background !== true;
  try {
    const result = await listTrades(id, undefined, query, dataRequestController?.signal);
    if (generation !== dataGeneration || requestId !== tradeRequest) return;
    const rows = result.data?.rows || [];
    trades.value = query.pageNum === 1 ? mergeTrades(rows, liveTrades.value).slice(0, query.pageSize) : rows;
    tradeTotal.value = result.data?.total || 0;
    tradePending.value = false;
    tradesLoaded = true;
    tradesError.value = '';
  } catch (error) {
    if (generation === dataGeneration && requestId === tradeRequest) {
      if (background !== true) trades.value = [];
      tradesLoaded = false;
      tradesError.value = queryError(error, background === true ? '成交刷新失败，保留上次数据' : '成交记录加载失败');
    }
  } finally {
    if (requestId === tradeRequest) tradeLoading.value = false;
  }
}

async function loadProtectionOrders(force = false) {
  if (protectionLoading.value || (!force && protectionLoaded.value && !protectionError.value)) return;
  const id = credentialId.value;
  if (!id) return;
  const generation = dataGeneration;
  const requestId = ++protectionRequest;
  const revision = protectionRevision;
  lastProtectionReadAt = Date.now();
  protectionLoading.value = true;
  try {
    const response = await listProtectionOrders(id, undefined, dataRequestController?.signal);
    if (generation !== dataGeneration || requestId !== protectionRequest) return;
    protectionOrders.value = replayProtectionSnapshot(response.data || [], protectionChanges, revision);
    protectionError.value = '';
    protectionLoaded.value = true;
    renderOverlays();
  } catch (error) {
    if (generation === dataGeneration && requestId === protectionRequest) {
      protectionError.value = queryError(error, '条件单查询失败');
      // Do not turn a failed read into an empty exchange order snapshot.
      renderOverlays();
    }
  } finally {
    if (requestId === protectionRequest) {
      protectionLoading.value = false;
      protectionRechecking.value = false;
    }
  }
}

async function loadOpenOrders(force = false, retryOnRevision = true) {
  const id = credentialId.value;
  if (!id || (!force && (ordersLoaded || ordersLoading))) return;
  const generation = dataGeneration;
  const requestId = ++ordersRequest;
  const revision = ordersRevision;
  ordersLoading = true;
  try {
    const result = await listOrders(id, undefined, dataRequestController?.signal);
    if (generation !== dataGeneration || requestId !== ordersRequest) return;
    if (revision === ordersRevision) {
      orders.value = result.data || [];
      ordersLoaded = true;
      ordersError.value = '';
    } else {
      ordersLoaded = false;
    }
  } catch (error) {
    if (generation === dataGeneration && requestId === ordersRequest) {
      ordersLoaded = false;
      ordersError.value = queryError(error, '委托加载失败');
    }
  } finally {
    if (generation === dataGeneration && requestId === ordersRequest) {
      ordersLoading = false;
      if (revision !== ordersRevision && activeTab.value === 'orders') {
        if (retryOnRevision) void loadOpenOrders(true, false);
        else ordersError.value = '委托更新期间发生变化，请重新加载';
      }
    }
  }
}

function handleDataTab(tab: string | number) {
  if (tab === 'trades' && !tradesLoaded) void loadTrades();
  if (tab === 'orders') {
    if (!ordersLoaded) void loadOpenOrders();
    if (!protectionLoaded.value) void loadProtectionOrders();
  }
}

async function switchChartContext(nextSymbol: string, nextInterval: string) {
  if (!nextSymbol) return;
  if (nextSymbol === chartDataSymbol && nextInterval === chartDataInterval) {
    if (symbolSwitchController) {
      symbolSwitchController.abort();
      symbolSwitchController = undefined;
      ++symbolRequest;
      chartLoading.value = false;
    }
    return;
  }
  symbolSwitchController?.abort();
  const controller = new AbortController();
  symbolSwitchController = controller;
  const requestId = ++symbolRequest;
  const generation = dataGeneration;
  const runMode = selectedMarketRunMode();
  const symbolChanged = nextSymbol !== chartDataSymbol;
  chartLoading.value = true;
  try {
    const [k, symbolResult] = await Promise.allSettled([
      listRealtimeKlines(nextSymbol, nextInterval, 1000, runMode, controller.signal),
      symbolChanged ? listSymbol({ pageNum: 1, pageSize: 1, symbol: nextSymbol }, controller.signal) : Promise.resolve(undefined)
    ]);
    if (controller.signal.aborted || generation !== dataGeneration || requestId !== symbolRequest || runMode !== selectedMarketRunMode()) return;
    price.value = undefined;
    if (k.status !== 'fulfilled') throw new Error(queryError(k.reason, nextSymbol + ' K线加载失败'));
    symbol.value = nextSymbol;
    interval.value = nextInterval;
    chartDataSymbol = nextSymbol;
    chartDataInterval = nextInterval;
    klines.value = k.value.data || [];
    if (symbolChanged) {
      symbolInfo.value = symbolResult.status === 'fulfilled' ? symbolResult.value?.data?.rows?.[0] : undefined;
      cacheQuantSymbolTickSize(symbolInfo.value?.symbol, symbolInfo.value?.priceTickSize);
      if (symbolInfo.value && !symbolOptions.value.some(item => String(item.id) === String(symbolInfo.value?.id))) {
        symbolOptions.value = [symbolInfo.value, ...symbolOptions.value];
      }
    }
    viewportSnapshot = { isRightEdge: true };
    initialRightGapApplied = false;
    renderChart();
    renderOverlays();
    connect();
  } catch (error) {
    if (!controller.signal.aborted && generation === dataGeneration && requestId === symbolRequest) {
      symbol.value = chartDataSymbol;
      interval.value = chartDataInterval;
      ElMessage.error(queryError(error, '图表数据加载失败，已保留原交易对和周期'));
    }
  } finally {
    if (symbolSwitchController === controller) symbolSwitchController = undefined;
    if (requestId === symbolRequest) chartLoading.value = false;
  }
}

async function loadKline(value: string) {
  await switchChartContext(symbol.value, value);
}

async function handleSymbolChange(value: string) {
  await switchChartContext(value, interval.value);
}

async function searchSymbols(keyword: string) {
  symbolSearchController?.abort();
  const controller = new AbortController();
  symbolSearchController = controller;
  const generation = ++symbolSearchGeneration;
  symbolLoading.value = true;
  try {
    const response = await listSymbol(
      {
        pageNum: 1,
        pageSize: 50,
        quoteAsset: 'USDT',
        ...(keyword ? { symbol: keyword } : { favorite: true })
      },
      controller.signal
    );
    if (generation !== symbolSearchGeneration || controller.signal.aborted) return;
    const merged = new Map(symbolOptions.value.map(item => [String(item.id), item]));
    for (const item of response.data?.rows || []) merged.set(String(item.id), item);
    symbolOptions.value = [...merged.values()];
  } catch {
    // The shared request interceptor reports genuine failures; canceled searches are expected.
  } finally {
    if (generation === symbolSearchGeneration) symbolLoading.value = false;
  }
}

function applyInitialChartRightGap() {
  if (!chart.value || !chartRef.value || initialRightGapApplied) return;
  // 留出 1/3 容器宽度的空白
  const rightGap = Math.max(0, chartRef.value.clientWidth / 2);
  (chart.value as any).setMaxOffsetRightDistance(rightGap);
  (chart.value as any).setOffsetRightDistance(rightGap);
  initialRightGapApplied = true;
}

// ==================== 实时行情处理 ====================
function applyEvent(e: any) {
  const eventSymbol = String(e.symbol || '').toUpperCase();
  if (e.type === 'MARK' && e.price && !e.replay && eventSymbol) {
    const matchingPositions = positions.value.filter(position => position.symbol.toUpperCase() === eventSymbol);
    if (matchingPositions.length) {
      const next = new Map(positionMarketMarks.value);
      next.set(eventSymbol, { price: String(e.price), receivedAt: Date.now() });
      positionMarketMarks.value = next;
      const returnRatePeaks = new Map(positionReturnRatePeaks.value);
      let changed = false;
      for (const position of matchingPositions) {
        const rate = positionMetrics(position, e.price).returnRate;
        const key = positionObservationPeakKey(credentialId.value, position);
        if (accountSnapshotAvailable.value && key !== undefined && rate !== undefined &&
            (returnRatePeaks.has(key) ? compareDecimal(rate, returnRatePeaks.get(key)) === 1 : true)) {
          returnRatePeaks.set(key, rate);
          changed = true;
        }
      }
      if (changed) positionReturnRatePeaks.value = returnRatePeaks;
    }
  }
  if (e.type === 'CONNECTING' && !eventSymbol) streamStatus.value = 'CONNECTING';
  else if (e.type === 'CONNECTED' && eventSymbol === symbol.value.toUpperCase()) streamStatus.value = 'CONNECTED';
  else if (e.type === 'ERROR' && (!eventSymbol || eventSymbol === symbol.value.toUpperCase())) {
    streamStatus.value = 'ERROR';
    ElMessage.error(e.message || '行情订阅失败');
  } else if (e.type === 'DISCONNECTED' && eventSymbol === symbol.value.toUpperCase()) {
    streamStatus.value = 'DISCONNECTED';
    price.value = undefined;
  } else if (eventSymbol !== symbol.value.toUpperCase()) return;
  else if (e.type === 'TRADE' && e.price)
    price.value = { ...(price.value as PriceSnapshot), lastTradePrice: e.price, observedAt: e.eventTime };
  else if (e.type === 'MARK' && e.price) {
    price.value = { ...(price.value as PriceSnapshot), markPrice: e.price, observedAt: e.eventTime };
  } else if (e.type === 'KLINE' && e.kline) {
    const i = klines.value.findIndex(x => x.openTime === e.kline.openTime);
    if (i < 0) klines.value = [...klines.value, e.kline].slice(-1000);
    else klines.value[i] = e.kline;
    const updatedBar = toChart([e.kline])[0];
    if (updatedBar) updateChartBar?.(updatedBar);
  }
}

function clearPositionReturnRatePeak(symbol: string, side: string) {
  const prefix = `${credentialId.value}|${symbol.toUpperCase()}|${side.toUpperCase()}|`;
  const next = new Map(positionReturnRatePeaks.value);
  for (const key of next.keys()) {
    if (key.startsWith(prefix)) next.delete(key);
  }
  positionReturnRatePeaks.value = next;
}

// ==================== SSE 连接 ====================
function openSse(
  url: string,
  eventName: string,
  onMessage: (data: string) => void,
  onError: (error: unknown) => void,
  onUnauthorized: () => void
): SseConnection {
  const controller = new AbortController();
  void (async () => {
    try {
      const response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${getToken() || ''}`,
          clientid: import.meta.env.VITE_APP_CLIENT_ID
        },
        signal: controller.signal
      });
      if (response.status === 401 || response.status === 403) {
        onUnauthorized();
        return;
      }
      if (!response.ok || !response.body) {
        const error = new Error(`SSE 请求失败: ${response.status}`) as Error & { status: number };
        error.status = response.status;
        throw error;
      }
      setQuantTimeZone(response.headers.get('X-Quant-Time-Zone') || undefined);
      setQuantServerTimeZone(response.headers.get('X-Quant-Server-Time-Zone') || undefined);
      (chart.value as any)?.setTimezone?.(getQuantTimeZone());
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let event = '';
      let data = '';
      const dispatch = () => {
        if (event === eventName && data) onMessage(data);
        event = '';
        data = '';
      };
      while (!controller.signal.aborted) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line) dispatch();
          else if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data += `${line.slice(5).trim()}\n`;
        }
      }
      if (!controller.signal.aborted) onError(new Error('SSE 连接已关闭'));
    } catch (error) {
      if (!controller.signal.aborted) onError(error);
    }
  })();
  return { close: () => controller.abort() };
}

function handleSseUnauthorized() {
  streamStatus.value = 'ERROR';
  positionReads.invalidate();
  accountReads.invalidate();
  accountSnapshotAvailable.value = false;
  dailyAccountBaseline.value = null;
  removeToken();
  if (retryTimer) clearTimeout(retryTimer);
  if (accountRetryTimer) clearTimeout(accountRetryTimer);
  slopeStreamRetries.forEach(timer => clearTimeout(timer));
  slopeStreamRetries.clear();
  ElMessage.error('登录状态已失效，请重新登录');
}

function selectedMarketRunMode() {
  return credentials.value.find(item => String(item.id) === String(credentialId.value))?.runMode || 'LIVE';
}

function connect() {
  if (!terminalForeground) return;
  const runMode = selectedMarketRunMode();
  const subscriptions = terminalMarketSubscriptions({ symbol: symbol.value, interval: interval.value }, positions.value);
  const key = `${runMode}|${subscriptions.map(item => `${item.symbol}:${item.interval}`).join(',')}`;
  if (marketStreamKey === key && marketStreams.length) return;
  closeMarketStream();
  marketStreamKey = key;
  streamStatus.value = 'CONNECTING';
  const generation = dataGeneration;
  const reconnect = () => {
    if (generation !== dataGeneration) return;
    streamStatus.value = 'DISCONNECTED';
    // An unexpected outage invalidates browser observations and both market-mark sources.
    // Planned chart switches preserve the existing observation window while account facts remain valid.
    positionReturnRatePeaks.value = new Map();
    positionMarketMarks.value = new Map();
    if (price.value) price.value = { ...price.value, markPrice: '' };
    closeMarketStream();
    retryTimer = setTimeout(connect, 3000);
  };
  for (let start = 0; start < subscriptions.length; start += 50) {
    const query = new URLSearchParams({ runMode });
    subscriptions.slice(start, start + 50).forEach(item => {
      query.append('symbol', item.symbol);
      query.append('interval', item.interval);
    });
    marketStreams.push(
      openSse(
        `${import.meta.env.VITE_APP_BASE_API}/quant/market/streams?${query}`,
        'quant.market',
        data => {
          try {
            const event = JSON.parse(data);
            applyEvent(event);
            if (event.type === 'ERROR' || event.type === 'DISCONNECTED') reconnect();
          } catch {
            streamStatus.value = 'ERROR';
          }
        },
        () => {
          streamStatus.value = 'DISCONNECTED';
          reconnect();
        },
        handleSseUnauthorized
      )
    );
  }
}

watch(
  () => {
    const credential = credentials.value.find(item => String(item.id) === String(credentialId.value));
    const subscriptions = terminalMarketSubscriptions({ symbol: symbol.value, interval: interval.value }, positions.value);
    return `${credential?.runMode || 'LIVE'}|${subscriptions.map(item => `${item.symbol}:${item.interval}`).join(',')}`;
  },
  () => connect(),
  { flush: 'post' }
);

watch(
  () => credentialId.value,
  () => {
    closeSlopeStream(); // Never retain another account's market snapshot.
    if (slopePanelVisible.value) connectSlopeStream();
  }
);

watch(
  () => shanghaiDateKey(now.value),
  day => {
    if (day === dailyBaselineDay.value) return;
    dailyBaselineDay.value = day;
    dailyAccountBaseline.value = null;
    dailyBaselineRequest++;
    if (dailyBaselineRefreshTimer) clearTimeout(dailyBaselineRefreshTimer);
    if (terminalForeground && credentialId.value !== undefined) {
      void refreshDailyBaseline(credentialId.value, day, dataGeneration);
    }
  }
);

function applyRawAccountEvent(rawJson: string | undefined) {
  if (!rawJson) return;
  try {
    const raw = parseBinanceAccountEvent(rawJson);
    if (raw.e === 'ACCOUNT_UPDATE' && raw.a) {
      accountRevision++;
      const eventPositionRevision = ++positionRevision;
      const transactionTime = Number(raw.T);
      const exchangeTime = Number.isSafeInteger(transactionTime) && transactionTime > 0 ? transactionTime : undefined;
      const usdt = (raw.a.B || []).find((item: any) => item.a === 'USDT');
      if (usdt && account.value && usdt.wb !== undefined) account.value.walletBalance = String(usdt.wb);
      let positionChanged = false;
      for (const item of Array.isArray(raw.a.P) ? raw.a.P : []) {
        if (!item.s || compareDecimal(item.pa, item.pa) === undefined) continue;
        const positionKey = positionSnapshotKey(String(item.s), String(item.ps || 'BOTH'));
        const priorEventTime = positionEventChanges.get(positionKey)?.exchangeTime;
        if (exchangeTime !== undefined && priorEventTime !== undefined && exchangeTime < priorEventTime) continue;
        const index = positions.value.findIndex(p => p.symbol === item.s && (p.side || 'BOTH') === (item.ps || 'BOTH'));
        const previous = positions.value[index];
        const row = mergeAccountPosition(previous, item);
        positionChanged ||= !previous || row.quantity !== previous.quantity || row.entryPrice !== previous.entryPrice;
        if (compareDecimal(row.quantity, '0') === 0) {
          if (index >= 0) positions.value.splice(index, 1);
          clearPositionReturnRatePeak(row.symbol, row.side);
          positionEventChanges.set(positionKey, { revision: eventPositionRevision, exchangeTime });
        } else if (index >= 0) positions.value[index] = row;
        else positions.value.push(row);
        if (compareDecimal(row.quantity, '0') !== 0) positionEventChanges.set(positionKey, { revision: eventPositionRevision, row, exchangeTime });
      }
      if (positionChanged || usdt) scheduleAccountHydration(eventPositionRevision - 1);
    }
    if (raw.e === 'ORDER_TRADE_UPDATE' && raw.o) {
      accountRevision++;
      const key = `${raw.o.s}:${raw.o.i}`;
      const time = Number(raw.o.T ?? raw.E);
      if (!Number.isFinite(time) || time >= (lastOrderEvents.get(key) || 0)) {
        ordersRevision++;
        orders.value = updateOrders(orders.value, raw.o);
        ordersError.value = '';
        if (Number.isFinite(time)) lastOrderEvents.set(key, time);
      }
      if (credentialId.value) {
        const trade = accountTrade(raw.o, credentialId.value, time => formatQuantTime(time));
        if (trade) {
          scheduleAccountHydration();
          const isNew =
            !liveTrades.value.some(row => row.symbol === trade.symbol && row.exchangeTradeId === trade.exchangeTradeId) &&
            !trades.value.some(row => row.symbol === trade.symbol && row.exchangeTradeId === trade.exchangeTradeId);
          liveTrades.value = mergeTrades(liveTrades.value, [trade]);
          trades.value = liveTradePage(trades.value, trade, tradeQuery.pageNum, tradeQuery.pageSize);
          if (isNew) tradePending.value = true;
        }
      }
    }
    if (raw.e === 'ALGO_UPDATE' && raw.o) {
      const key = `${raw.o.s}:${raw.o.aid}`;
      const time = Number(raw.T ?? raw.E);
      if (!Number.isFinite(time) || time < (lastProtectionEvents.get(key) || 0)) return;
      lastProtectionEvents.set(key, time);
      protectionRevision++;
      const existed = protectionOrders.value.some(item => (item.symbol + ':' + item.algoId) === key);
      protectionOrders.value = updateProtectionOrders(protectionOrders.value, raw.o, time);
      const row = protectionOrders.value.find(item => `${item.symbol}:${item.algoId}` === key);
      protectionChanges.set(key, { revision: protectionRevision, row });
      if (!existed && row && !row.purpose && ['STOP', 'STOP_MARKET'].includes(row.type)) requestProtectionPurpose();
      // A protection change can precede the persisted ladder step; refresh its authoritative projection.
      if (positions.value.some(position => position.symbol === raw.o.s &&
          (!raw.o.ps || raw.o.ps === "BOTH" || directionCode(position) === raw.o.ps))) {
        scheduleAccountHydration(positionRevision, true, true);
      }
    }
  } catch {
    // 保留 SSE 连接，等待下一条有效事件或 REST 恢复快照。
  }
}

async function refreshPositionsAfterAccountReconnect() {
  const id = credentialId.value;
  if (!id) return;
  const generation = dataGeneration;
  const request = ++positionSnapshotRequest;
  const snapshotRevision = positionRevision;
  const accountRevisionBeforeRequest = accountRevision;
  const positionRead = positionReads.begin();
  const balanceRead = accountReads.begin();
  const signal = dataRequestController?.signal;
  const isCurrent = () => generation === dataGeneration && request === positionSnapshotRequest && !signal?.aborted && terminalForeground;
  void getAccountSnapshot(id, signal).then(response => {
    if (isCurrent() && accountRevisionBeforeRequest === accountRevision && accountReads.accept(balanceRead)) account.value = response.data;
  }).catch(() => undefined);
  try {
    const response = await listTerminalPositions(id, undefined, signal);
    if (!isCurrent()) return;
    if (positionReads.accept(positionRead)) {
      clearDeferredPositionRetry();
      positions.value = mergePositionSnapshots(response.data || [], positionEventChanges, snapshotRevision);
      accountSnapshotAvailable.value = true;
      renderOverlays();
    }
    connect();
    void loadProtectionOrders(true);
  } catch (error) {
    if (!isCurrent() || !positionReads.eligible(positionRead)) return;
    accountSnapshotAvailable.value = false;
    scheduleDeferredPositionRetry(error);
  }
}

function connectAccountStream() {
  accountStream?.close();
  if (accountRetryTimer) clearTimeout(accountRetryTimer);
  accountRetryTimer = undefined;
  if (!terminalForeground || !credentialId.value) return;
  lastAccountEvents.clear();
  positionSnapshotRequest++;
  const generation = dataGeneration;
  const snapshotRevision = accountRevision;
  const snapshotPositionRevision = positionRevision;
  const positionBaseline = positionReads.version();
  const balanceBaseline = accountReads.version();
  const positionRead = positionReads.begin();
  const balanceRead = accountReads.begin();
  let hasReceivedSnapshot = false;
  const q = new URLSearchParams({ credentialId: String(credentialId.value) });
  accountStream = openSse(
    `${import.meta.env.VITE_APP_BASE_API}/quant/account/stream?${q}`,
    'quant.account',
    data => {
      try {
        const event = JSON.parse(data);
        if (generation !== dataGeneration) return;
        if (event.type === 'POSITION_MAX_RETURN') {
          if (String(event.credentialId) === String(credentialId.value)) applyPositionPerformanceEvent(event.performance);
          return;
        }
        if (!['ACCOUNT_UPDATE', 'ORDER_TRADE_UPDATE', 'ALGO_UPDATE', 'CONNECTED', 'SNAPSHOT', 'DISCONNECTED'].includes(event.type)) return;
        if (String(event.credentialId) !== String(credentialId.value)) return;
        if (displayOnlySnapshot.value && ['ACCOUNT_UPDATE', 'ORDER_TRADE_UPDATE', 'ALGO_UPDATE'].includes(event.type)) {
          // A newer private event invalidates the first-paint view; never resurrect its old positions.
          displayOnlySnapshot.value = undefined;
          cachedFunds.value = undefined;
          accountSyncPending.value = false;
        }
        const eventAt = Date.parse(event.eventTime || '');
        if (!['SNAPSHOT', 'ORDER_TRADE_UPDATE', 'ALGO_UPDATE'].includes(event.type)) {
          if (Number.isFinite(eventAt) && eventAt < (lastAccountEvents.get(event.type) || 0)) return;
          if (Number.isFinite(eventAt)) lastAccountEvents.set(event.type, eventAt);
        }

        if (event.type === 'SNAPSHOT') {
          accountRetryCount = 0;
          const reconnectedSnapshot = hasReceivedSnapshot;
          hasReceivedSnapshot = true;
          if (!protectionLoading.value) void loadProtectionOrders();
          if (reconnectedSnapshot) void refreshPositionHistories();
          const changed = snapshotRevision !== accountRevision;
          // An initial server snapshot can have been sampled before a client verification already applied.
          if (event.accountSnapshotAvailable && event.account && !changed && accountReads.version() === balanceBaseline && accountReads.accept(balanceRead)) account.value = event.account;
          if (reconnectedSnapshot) {
            // The server snapshot may have started before an event that is still queued for delivery.
            // A fresh client-side read captures the current revision before its own REST request.
            positionReads.invalidate();
            accountReads.invalidate();
            accountSnapshotAvailable.value = false;
            void refreshPositionsAfterAccountReconnect();
          } else if (!accountSnapshotAvailable.value && event.positionsSnapshotAvailable && Array.isArray(event.positions) && positionReads.version() === positionBaseline && positionReads.accept(positionRead)) {
            positions.value = mergePositionSnapshots(
              event.positions, positionEventChanges, snapshotPositionRevision
            );
            accountSnapshotAvailable.value = true;
            // A plain SSE row has no verified cycle identity; never copy the previous ladder by price.
            if (positions.value.some(position => position.ladder === undefined)) scheduleAccountHydration(snapshotPositionRevision, true, true);
          } else if (!accountSnapshotAvailable.value && !event.positionsSnapshotSkipped && positionReads.eligible(positionRead)) {
            accountSnapshotAvailable.value = false;
          }
          if (event.ordersSnapshotAvailable && Array.isArray(event.orders) && !changed) {
            orders.value = event.orders;
            ordersError.value = '';
          }
          if (changed) scheduleAccountHydration(snapshotPositionRevision);
          applyRawAccountEvent(event.rawJson);
        } else if (event.type === 'CONNECTED') {
          // The initial CONNECTED is followed by the controller's initial SNAPSHOT.
          // A later CONNECTED means the exchange private stream itself was rebuilt.
          if (hasReceivedSnapshot) {
            positionReconcileRequest++;
            positionReads.invalidate();
            accountReads.invalidate();
            accountSnapshotAvailable.value = false;
            void refreshPositionsAfterAccountReconnect();
          }
        } else if (event.type === 'DISCONNECTED') {
          if (displayOnlySnapshot.value) cachedFunds.value = undefined;
          displayOnlySnapshot.value = undefined;
          positionReconcileRequest++;
          positionSnapshotRequest++;
          positionReads.invalidate();
          accountReads.invalidate();
          accountSnapshotAvailable.value = false;
          account.value = undefined;
          orders.value = [];
          ordersLoaded = false;
          ordersLoading = false;
          ordersRevision++;
          ordersRequest++;
          ordersError.value = '账户数据暂不可用';
          protectionOrders.value = [];
          protectionLoaded.value = false;
          protectionRechecking.value = false;
          accountSyncPending.value = false;
          protectionError.value = '账户连接已断开';
        } else {
          // ACCOUNT_UPDATE and order events are incremental facts, not full snapshots.
          applyRawAccountEvent(event.rawJson);
        }
        renderOverlays();
      } catch {
        // 忽略无效的账户事件，连接仍保持。
      }
    },
    (error: unknown) => {
      if (generation !== dataGeneration) return;
      positionReconcileRequest++;
      positionSnapshotRequest++;
      positionReads.invalidate();
      accountReads.invalidate();
      ordersError.value = '账户连接已断开';
      protectionOrders.value = [];
      protectionLoaded.value = false;
      protectionRechecking.value = false;
      accountSyncPending.value = false;
      protectionError.value = '账户连接已断开';
      accountSnapshotAvailable.value = false;
      account.value = undefined;
      orders.value = [];
      ordersLoaded = false;
      ordersLoading = false;
      ordersRevision++;
      ordersRequest++;
      renderOverlays();
      accountStream?.close();
      const leaseNotOwned = (error as { status?: number } | undefined)?.status === 409;
      const retryDelay = accountStreamRetryDelay(accountRetryCount++, leaseNotOwned);
      accountRetryTimer = setTimeout(() => {
        accountRetryTimer = undefined;
        connectAccountStream();
      }, retryDelay);
    },
    handleSseUnauthorized
  );
}
// ==================== 实时斜率面板逻辑 ====================
function clearSlopeSnapshot(row: SlopeRow, status: SlopeRow['status'], resetSequence = false, preserveDisplay = false) {
  if (!preserveDisplay) {
    row.lastDisplay = undefined;
    row.maCrossWindow = undefined;
    row.maCrossReading = undefined;
  }
  row.maCrossRequest?.abort();
  row.maCrossRequest = undefined;
  row.maCrossRetryAt = undefined;
  row.maCrossCandle = undefined;
  row.maCrossLive = false;
  row.maCrossMovement = undefined;
  row.status = status;
  if (resetSequence) {
    row.sequence = undefined;
    row.instanceId = undefined;
  }
  row.currentPrice = undefined;
  row.referencePrice = undefined;
  row.slopePercent = undefined;
  row.degrees = undefined;
  row.slopeReady = false;
  row.slopeFreshForMillis = 0;
  row.slopeReceivedAtLocal = undefined;
  row.ma5 = undefined;
  row.ma7 = undefined;
  row.maTrend = undefined;
  row.maReady = false;
  row.maBlockReason = undefined;
  row.maLastClosedKlineOpenTime = undefined;
  row.maFreshForMillis = 0;
  row.maReceivedAtLocal = undefined;
  row.displayCurrentPrice = undefined;
  row.displayDegrees = undefined;
  row.displayFreshForMillis = 0;
  row.displayReceivedAtLocal = undefined;
  row.displaySource = undefined;
  row.dataSource = undefined;
  row.slopeBlockReason = status === 'DISCONNECTED' ? 'STREAM_DISCONNECTED' : 'STREAM_CONNECTING';
}

function closeSlopeStream(resetState = true) {
  slopeStreamGeneration++;
  slopeRows.value.forEach(row => {
    row.maCrossRequest?.abort();
    row.maCrossRequest = undefined;
    row.maCrossRetryAt = undefined;
  });
  slopeStreams.forEach(connection => connection.close());
  slopeStreams = [];
  slopeStreamRetries.forEach(timer => clearTimeout(timer));
  slopeStreamRetries.clear();
  if (resetState) {
    slopeRows.value.forEach(row => clearSlopeSnapshot(row, 'CONNECTING', true));
  }
}

function isSlopeFresh(row: SlopeRow): boolean {
  return row.slopeReady === true && row.slopeReceivedAtLocal !== undefined
    && now.value - row.slopeReceivedAtLocal < (row.slopeFreshForMillis ?? 0);
}

function isDisplaySlopeFresh(row: SlopeRow): boolean {
  return (row.displayFreshForMillis ?? 0) > 0 && row.displayReceivedAtLocal !== undefined
    && now.value - row.displayReceivedAtLocal < (row.displayFreshForMillis ?? 0);
}

function isSlopeDisplayFallbackFresh(row: SlopeRow): boolean {
  return !isSlopeFresh(row) && isDisplaySlopeFresh(row)
    && compareDecimal(row.displayCurrentPrice, '0') === 1 && Number.isFinite(row.displayDegrees);
}

function isSlopeCached(row: SlopeRow): boolean {
  return !!row.lastDisplay && !isSlopeFresh(row) && !isSlopeDisplayFallbackFresh(row);
}

function rememberSlopeDisplay(row: SlopeRow) {
  const primary = isSlopeFresh(row);
  const fallback = isSlopeDisplayFallbackFresh(row);
  const value = primary ? row.currentPrice : fallback ? row.displayCurrentPrice : undefined;
  const degrees = primary ? row.degrees : fallback ? row.displayDegrees : undefined;
  if (value !== undefined && compareDecimal(value, '0') === 1 && degrees !== undefined && Number.isFinite(degrees)) {
    row.lastDisplay = { price: value, degrees };
  }
}

function isMaCrossReadingFresh(row: SlopeRow): boolean {
  return row.maCrossLive === true && isSlopeFresh(row);
}

function maCrossReadingLabel(row: SlopeRow): string {
  if (!row.maCrossReading) return '等待连续历史K线及合约成交价';
  const prefix = isMaCrossReadingFresh(row) ? '实时合约行情' : '上次有效均线差';
  return prefix + ' · MA5: ' + row.maCrossReading.ma5 + ' / MA60: ' + row.maCrossReading.ma60 +
    ' · 原价差: ' + row.maCrossReading.difference +
    (isMaCrossReadingFresh(row) && row.maCrossMovement ? ' · 最近变化: ' + row.maCrossMovement.label : '');
}

function applyMaCrossReading(row: SlopeRow): boolean {
  if (!row.maCrossWindow || row.maCrossWindow.candleOpen !== row.maCrossCandle || !isSlopeFresh(row) || !row.currentPrice) return false;
  const reading = maCrossReading(row.maCrossWindow, row.currentPrice);
  if (!reading) return false;
  const previous = row.maCrossLive ? row.maCrossReading?.deviationRate : undefined;
  const movement = maCrossMovement(previous, reading.deviationRate);
  // Repeated equal quotes retain only the most recent distinct change; reconnect starts a new comparison.
  row.maCrossMovement = previous === undefined ? undefined : movement ?? row.maCrossMovement;
  row.maCrossReading = reading;
  row.maCrossLive = true;
  return true;
}

function updateMaCrossReading(row: SlopeRow, eventTime: unknown) {
  row.maCrossCandle = maCrossCandleOpen(row.interval, eventTime);
  if (isSlopeFresh(row) && row.maCrossCandle !== undefined && applyMaCrossReading(row)) return;
  row.maCrossLive = false;
  row.maCrossMovement = undefined;
  if (!isSlopeFresh(row) || row.maCrossCandle === undefined) return;
  if (row.maCrossRequest || Date.now() < (row.maCrossRetryAt ?? 0)) return;
  const controller = new AbortController();
  row.maCrossRequest = controller;
  row.maCrossRetryAt = Date.now() + 5000;
  // One bounded read per symbol/candle; retain the verified window across page/tab resumes.
  void listRealtimeKlines(row.symbol, row.interval, 64, selectedMarketRunMode(), controller.signal)
    .then(response => {
      if (controller.signal.aborted || row.maCrossRequest !== controller || row.maCrossCandle === undefined) return;
      row.maCrossWindow = maCrossWindow(response.data || [], row.interval, row.maCrossCandle);
      applyMaCrossReading(row);
    }).catch(() => undefined).finally(() => {
      if (row.maCrossRequest === controller) row.maCrossRequest = undefined;
    });
}

const slopeStatusIcons = { runtime: CircleCheckFilled, monitor: View, fallback: WarningFilled, waiting: Clock, unavailable: CircleCloseFilled };
const slopeStatus = (row: SlopeRow) => {
  const status = slopeStatusPresentation(row, isSlopeFresh(row), isSlopeDisplayFallbackFresh(row));
  if (slopeIsMaCross.value) {
    return isMaCrossReadingFresh(row)
      ? { kind: 'monitor' as const, label: maCrossReadingLabel(row) + ' · 交叉独立决策' }
      : { kind: 'waiting' as const, label: maCrossReadingLabel(row) };
  }
  if (isSlopeCached(row)) return { ...status, label: '上次有效行情 · ' + status.label };
  return status;
};

function isSlopeMaFresh(row: SlopeRow): boolean {
  return row.maReady === true && row.maReceivedAtLocal !== undefined
    && now.value - row.maReceivedAtLocal < (row.maFreshForMillis ?? 0);
}

/*function slopeStatusText(row: SlopeRow): string {
  if (row.status !== 'CONNECTED') return statusText(row.status);
  const decision = isSlopeFresh(row) ? '斜' : '斜待';
  const ma = isSlopeMaFresh(row) ? 'MA' : 'MA待';
  return `${decision} / ${ma}`;
  // const display = isDisplaySlopeFresh(row) ? '展示斜率正常' : '展示斜率等待';
  // const decision = isSlopeFresh(row) ? '决策斜率正常' : '决策斜率等待';
  // const ma = isSlopeMaFresh(row) ? 'MA正常' : 'MA未就绪';
  // return `${display} / ${decision} / ${ma}`;
}*/

watch(now, current => {
  slopeRows.value.forEach(row => {
    if (row.slopeReady && row.slopeReceivedAtLocal !== undefined
      && current - row.slopeReceivedAtLocal >= (row.slopeFreshForMillis ?? 0)) {
      row.currentPrice = undefined;
      row.referencePrice = undefined;
      row.slopePercent = undefined;
      row.degrees = undefined;
      row.slopeReady = false;
      row.slopeBlockReason = 'STALE_EVENT';
      row.maCrossLive = false;
      row.maCrossMovement = undefined;
    }
    if (row.displayFreshForMillis && row.displayReceivedAtLocal !== undefined
      && current - row.displayReceivedAtLocal >= row.displayFreshForMillis) {
      row.displayCurrentPrice = undefined;
      row.displayDegrees = undefined;
      row.displayFreshForMillis = 0;
    }
    if (row.maReady && row.maReceivedAtLocal !== undefined
      && current - row.maReceivedAtLocal >= (row.maFreshForMillis ?? 0)) {
      row.ma5 = undefined;
      row.ma7 = undefined;
      row.maTrend = undefined;
      row.maReady = false;
      row.maBlockReason = 'STALE_EVENT';
    }
  });
});

function connectSlopeStream() {
  closeSlopeStream(false);
  if (!terminalForeground || !slopePanelVisible.value || !slopeStrategyId.value || !credentialId.value || !slopeRows.value.length) return;
  const generation = slopeStreamGeneration;
  slopeRows.value.forEach(row => clearSlopeSnapshot(row, 'CONNECTING', true, true));

  const query = new URLSearchParams({
    strategyId: String(slopeStrategyId.value),
    credentialId: String(credentialId.value),
    interval: interval.value
  });
  let connection: SseConnection;
  connection = openSse(
    `${import.meta.env.VITE_APP_BASE_API}/quant/strategy/slope/stream?${query}`,
    'quant.strategy.slope',
    data => {
      if (generation !== slopeStreamGeneration) return;
      try {
        const event = JSON.parse(data);
        if (event.type === 'CONNECTED') {
          slopeRows.value.forEach(row => { row.status = 'CONNECTED'; });
          return;
        }
        if (!event.symbol || typeof event.symbol !== 'string' || typeof event.interval !== 'string') return;
        const row = slopeRowsByMarket.value.get(`${event.symbol}:${event.interval}`);
        if (!row) return;
        // MA uses contract trades/current K-line, never MARK, for its moving averages.
        if (slopeIsMaCross.value && event.slopeReady === true && event.displaySource === 'MARK') return;
        const instanceId = event.instanceId == null ? undefined : String(event.instanceId);
        if (row.instanceId !== instanceId) {
          row.sequence = undefined;
        }
        row.instanceId = instanceId;
        const sequence = Number(event.sequence);
        if (!Number.isSafeInteger(sequence) || (row.sequence !== undefined && sequence <= row.sequence)) return;
        row.sequence = sequence;
        if (slopeIsMaCross.value && !isMaCrossReadingFresh(row)) {
          row.maCrossLive = false;
          row.maCrossMovement = undefined;
        }
        row.dataSource = slopeTelemetrySource(event);
        row.status = 'CONNECTED';

        const receivedAt = Date.now();
        row.slopeReady = event.slopeReady === true && Number(event.slopeFreshForMillis) > 0;
        row.slopeBlockReason = row.slopeReady ? undefined
          : typeof event.slopeBlockReason === 'string' ? event.slopeBlockReason : 'SLOPE_NOT_READY';
        row.slopeFreshForMillis = Math.max(0, Number(event.slopeFreshForMillis) || 0);
        row.slopeReceivedAtLocal = receivedAt;
        row.currentPrice = row.slopeReady && event.currentPrice != null ? String(event.currentPrice) : undefined;
        row.referencePrice = row.slopeReady && event.referenceOpenPrice != null ? String(event.referenceOpenPrice) : undefined;
        row.slopePercent = row.slopeReady && event.slopePercent != null ? Number(event.slopePercent) : undefined;
        row.degrees = row.slopeReady && event.degrees != null ? Number(event.degrees) : undefined;
        if (!slopeIsMaCross.value && event.entryThreshold != null && Number.isFinite(Number(event.entryThreshold))) {
          row.entryAngleDegrees = Number(event.entryThreshold);
        }

        row.maReady = event.maReady === true && Number(event.maFreshForMillis) > 0;
        row.maFreshForMillis = Math.max(0, Number(event.maFreshForMillis) || 0);
        row.maReceivedAtLocal = receivedAt;
        row.ma5 = row.maReady && event.ma5 != null ? String(event.ma5) : undefined;
        row.ma7 = row.maReady && event.ma7 != null ? String(event.ma7) : undefined;
        row.maTrend = row.maReady ? event.maTrend as SlopeRow['maTrend'] : undefined;
        row.maBlockReason = row.maReady ? undefined : String(event.maBlockReason || 'MA_NOT_READY');
        row.maLastClosedKlineOpenTime = event.maLastClosedKlineOpenTime || undefined;

        row.displayFreshForMillis = slopeIsMaCross.value ? 0 : Math.max(0, Number(event.displayFreshForMillis) || 0);
        row.displayReceivedAtLocal = receivedAt;
        row.displayCurrentPrice = row.displayFreshForMillis > 0 && event.displayCurrentPrice != null
          ? String(event.displayCurrentPrice) : undefined;
        row.displayDegrees = row.displayFreshForMillis > 0 && event.displayDegrees != null
          ? Number(event.displayDegrees) : undefined;
        row.displaySource = event.displaySource === 'MARK' ? 'MARK' : 'TRADE_KLINE';
        rememberSlopeDisplay(row);
        if (slopeIsMaCross.value) updateMaCrossReading(row, event.eventTime);
      } catch {
        // 忽略不完整的遥测消息，不保留或推断 MA 状态。
      }
    },
    () => {
      if (generation !== slopeStreamGeneration) return;
      connection.close();
      slopeStreams = slopeStreams.filter(item => item !== connection);
      slopeRows.value.forEach(row => clearSlopeSnapshot(row, 'DISCONNECTED', false, true));
      if (!terminalForeground || !slopePanelVisible.value || slopeStreamRetries.has(0)) return;
      const timer = setTimeout(() => {
        slopeStreamRetries.delete(0);
        connectSlopeStream();
      }, 3000);
      slopeStreamRetries.set(0, timer);
    },
    handleSseUnauthorized
  );
  slopeStreams.push(connection);
}

function slopeEntryAngle(binding: StrategySymbolBinding): number | undefined {
  if (slopeIsMaCross.value) return undefined;
  try {
    const strategy = strategies.value.find(item => String(item.id) === String(slopeStrategyId.value));
    const params = { ...JSON.parse(strategy?.paramsJson || '{}'), ...JSON.parse(binding.paramsJson || '{}') };
    const raw = params.entryAngleDegrees;
    const threshold = raw === undefined ? 60 : Number(raw);
    return raw !== null && raw !== '' && Number.isFinite(threshold) && threshold > 0 && threshold < 90 ? threshold : undefined;
  } catch {
    return undefined;
  }
}

function slopeMaDirection(row: SlopeRow): 'UP' | 'DOWN' | undefined {
  if (!isSlopeMaFresh(row) || compareDecimal(row.ma5, row.ma5) === undefined || compareDecimal(row.ma7, row.ma7) === undefined) return undefined;
  const comparison = compareDecimal(row.ma5, row.ma7);
  if (comparison === 1) return 'UP';
  if (comparison === -1) return 'DOWN';
  return undefined;
}

function slopeRowClassName({ row }: { row: Partial<SlopeRow> }): string {
  if (slopeIsMaCross.value) return '';
  if (row.status !== 'CONNECTED' || !isSlopeFresh(row as SlopeRow) || !Number.isFinite(row.degrees) || row.entryAngleDegrees === undefined) return '';
  const degrees = Math.abs(row.degrees!);
  if (degrees > row.entryAngleDegrees) return 'slope-row-danger';
  return degrees >= Math.max(0, row.entryAngleDegrees - 10) ? 'slope-row-warning' : '';
}

async function openSlopePanel() {
  slopeLoadController?.abort();
  const controller = new AbortController();
  slopeLoadController = controller;
  const generation = ++slopeLoadGeneration;

  slopePanelVisible.value = true;
  closeSlopeStream();
  slopeRows.value = [];
  slopeLoadError.value = '';
  slopeSymbolErrors.value = [];
  if (!slopeStrategyId.value) {
    slopeLoading.value = false;
    if (slopeLoadController === controller) slopeLoadController = undefined;
    return;
  }
  const strategyIdForLoad = slopeStrategyId.value;
  slopeLoading.value = true;
  try {
    const bindings = (await listStrategySymbols(strategyIdForLoad, controller.signal)).data || [];
    if (controller.signal.aborted || generation !== slopeLoadGeneration || !slopePanelVisible.value) return;
    const activeBindings = bindings.filter((item: StrategySymbolBinding) => item.status !== '1');
    const resolved = await Promise.all(
      activeBindings.map(async binding => {
        try {
          const item = await getSymbol(binding.symbolId, controller.signal);
          return { binding, symbol: item.data?.symbol };
        } catch {
          return { binding, symbol: undefined };
        }
      })
    );
    if (controller.signal.aborted || generation !== slopeLoadGeneration || !slopePanelVisible.value) return;
    slopeSymbolErrors.value = resolved.filter(item => !item.symbol).map(item => String(item.binding.symbolId));
    const rows = resolved
      .filter(item => item.symbol)
      .map(item => ({
        symbol: item.symbol!,
        interval: item.binding.intervalCode || interval.value,
        entryAngleDegrees: slopeEntryAngle(item.binding),
        status: 'CONNECTING' as const
      }));
    slopeRows.value = rows;
    connectSlopeStream();
  } catch {
    if (!controller.signal.aborted && generation === slopeLoadGeneration && slopePanelVisible.value) {
      slopeLoadError.value = '策略交易对列表加载失败';
    }
  } finally {
    if (generation === slopeLoadGeneration) {
      slopeLoading.value = false;
      if (slopeLoadController === controller) slopeLoadController = undefined;
    }
  }
}

function hideSlopePanel() {
  // 收起面板只改变布局，不关闭实时行情订阅。
  slopePanelVisible.value = false;
}

function toggleSlopePanel() {
  if (slopePanelVisible.value) {
    hideSlopePanel();
    return;
  }
  if (slopeRows.value.length || slopeLoading.value) {
    slopePanelVisible.value = true;
    if (slopeRows.value.length && !slopeStreams.length) connectSlopeStream();
    return;
  }
  void openSlopePanel();
}

// ==================== 账户与行情数据刷新 ====================
async function loadMarketData(id: string | number | undefined, generation: number, signal: AbortSignal, keepAccount = false) {
  const requestId = ++symbolRequest;
  const marketSymbol = symbol.value;
  const marketInterval = interval.value;
  const [k, s] = await Promise.allSettled([
    id ? listRealtimeKlines(marketSymbol, marketInterval, 1000, selectedMarketRunMode(), signal) : Promise.resolve({ data: [] as KlineSnapshot[] }),
    listSymbol({ pageNum: 1, pageSize: 1, symbol: marketSymbol }, signal)
  ]);
  if (generation !== dataGeneration || signal.aborted || requestId !== symbolRequest) return false;

  const retainedCandles = k.status === 'rejected' && keepAccount && chartDataSymbol === marketSymbol && chartDataInterval === marketInterval && klines.value.length > 0;
  if (k.status === 'fulfilled') klines.value = k.value.data || [];
  else if (!retainedCandles) {
    klines.value = [];
    ElMessage.error(`${marketSymbol} K线加载失败，已清理旧图表数据`);
  } else {
    // Same account and chart only: a transient failure does not erase confirmed candles.
    ElMessage.warning(`${marketSymbol} K线同步失败，保留上次数据`);
  }

  if (s.status === 'fulfilled') symbolInfo.value = s.value.data?.rows?.[0];
  else if (!keepAccount || chartDataSymbol !== marketSymbol || chartDataInterval !== marketInterval) symbolInfo.value = undefined;
  cacheQuantSymbolTickSize(symbolInfo.value?.symbol, symbolInfo.value?.priceTickSize);
  if (symbolInfo.value && !symbolOptions.value.some(item => String(item.id) === String(symbolInfo.value?.id))) {
    symbolOptions.value = [symbolInfo.value, ...symbolOptions.value];
  }
  void ensureQuantSymbolTickSizes().catch(() => undefined);

  if (!retainedCandles) renderChart();
  renderOverlays();
  chartLoading.value = false;
  chartDataSymbol = marketSymbol;
  chartDataInterval = marketInterval;
  return true;
}

/** Cold-paint only: never replace existing confirmed data or authorize a close. */
async function loadDisplayOnlySnapshot(id: string | number, signal: AbortSignal, isCurrent: () => boolean) {
  const accountBefore = accountRevision;
  const positionBefore = positionRevision;
  if (accountSnapshotAvailable.value || account.value || positions.value.length || cachedFunds.value) return;
  try {
    const response = await getTerminalDisplaySnapshot(id, signal);
    const view = response.data;
    if (!isCurrent() || accountSnapshotAvailable.value || account.value || positions.value.length || cachedFunds.value ||
        accountBefore !== accountRevision || positionBefore !== positionRevision || view?.displayOnly !== true ||
        !view.account || !Array.isArray(view.positions) || !view.verifiedAt) return;
    // Only a successful strict account/position read may flip accountSnapshotAvailable.
    const pnl = aggregateSnapshotPositionPnl(view.positions);
    const equity = pnl === undefined ? undefined : addDecimal(view.account.walletBalance, pnl);
    displayOnlySnapshot.value = view;
    cachedFunds.value = { pnl, equity, verifiedAt: view.verifiedAt };
    accountSyncPending.value = true;
  } catch {
    // Optional local first paint never affects the original exchange verification.
  }
}

async function loadAccountData(id: string | number, generation: number, signal: AbortSignal, forceProtection = false, refreshBaseline = true) {
  const requestId = ++accountDataRequest;
  const positionSnapshotRevision = positionRevision;
  const accountSnapshotRevision = accountRevision;
  const baselineDay = dailyBaselineDay.value || shanghaiDateKey(now.value);
  const isCurrent = () =>
    generation === dataGeneration &&
    requestId === accountDataRequest &&
    !signal.aborted &&
    String(credentialId.value) === String(id);

  void loadDisplayOnlySnapshot(id, signal, isCurrent);
  const positionReadToken = positionReads.begin();
  const balanceReadToken = accountReads.begin();
  const positionRead = listTerminalPositions(id, undefined, signal).then(response => {
    if (!isCurrent() || !positionReads.accept(positionReadToken)) return;
    positions.value = mergePositionSnapshots(response.data || [], positionEventChanges, positionSnapshotRevision);
    accountSnapshotAvailable.value = true;
    renderOverlays();
    connect();
  }).catch(error => {
    if (!isCurrent() || !positionReads.eligible(positionReadToken)) return;
    accountSyncPending.value = false;
    connect();
    scheduleDeferredPositionRetry(error);
  });

  const balanceRead = getAccountSnapshot(id, signal).then(response => {
    if (isCurrent() && accountSnapshotRevision === accountRevision && accountReads.accept(balanceReadToken)) account.value = response.data;
  }).catch(() => undefined);

  if (refreshBaseline || !dailyAccountBaseline.value) {
    void getDailyAccountBaseline(id, signal).then(response => {
      if (!isCurrent() || dailyBaselineDay.value !== baselineDay) return;
      dailyAccountBaseline.value = response.data;
      if (!response.data) scheduleDailyBaselineRetry(id, baselineDay, generation);
    }).catch(() => {
      if (isCurrent() && dailyBaselineDay.value === baselineDay) {
        scheduleDailyBaselineRetry(id, baselineDay, generation);
      }
    });
  }

  void refreshStrategyInstances(id, signal).catch(() => undefined);

  void readTerminalPages(pageNum => listStrategyPositionStates({ pageNum, pageSize: 100, credentialId: id }, signal), signal).then(rows => {
    if (isCurrent()) positionHistories.value = mergePositionHistories(rows);
  }).catch(() => undefined);

  void loadProtectionOrders(forceProtection);
  await Promise.allSettled([positionRead, balanceRead]);
  return isCurrent();
}

async function refreshAccountData() {
  if (loading.value) {
    accountRefreshPending = true;
    return;
  }
  const requestId = ++refreshRequest;
  loading.value = true;
  try {
    const id = credentialId.value;
    const signal = dataRequestController?.signal;
    if (!id || !signal || signal.aborted) return;
    const generation = dataGeneration;
    const refreshed = await loadAccountData(id, generation, signal, true);
    if (!refreshed) return;
    if (activeTab.value === 'orders') void loadOpenOrders(true);
    else if (activeTab.value === 'trades') void loadTrades();
  } finally {
    if (requestId === refreshRequest) {
      loading.value = false;
      if (accountRefreshPending) {
        accountRefreshPending = false;
        void refreshAccountData();
      }
    }
  }
}

// ==================== 数据加载主流程 ====================

async function loadData() {
  if (!terminalForeground) return;
  const id = credentialId.value;
  const accountKey = id == null ? undefined : String(id);
  const keepAccount = accountKey !== undefined && loadedAccountKey === accountKey;
  // Keep the same account's last verified display during refresh; strict operations stay disabled until REST verification.
  cachedFunds.value = keepAccount ? (accountSnapshotAvailable.value
    ? { pnl: currentUnrealizedPnl.value, equity: currentAccountEquity.value, dailyReturn: dailyReturnRate.value }
    : cachedFunds.value) : undefined;
  accountSyncPending.value = !!cachedFunds.value;
  displayOnlySnapshot.value = undefined;
  protectionRechecking.value = keepAccount && !protectionError.value && (protectionLoaded.value || protectionRechecking.value);
  loadedAccountKey = accountKey;
  symbolSwitchController?.abort();
  symbolSwitchController = undefined;
  dataRequestController?.abort();
  const controller = new AbortController();
  dataRequestController = controller;
  const signal = controller.signal;
  const generation = ++dataGeneration;
  chartLoading.value = true;
  positionSnapshotRequest++;
  ++symbolRequest;
  ++tradeRequest;
  ++ordersRequest;
  ordersRevision = 0;
  ++protectionRequest;
  ordersLoaded = false;
  ordersLoading = false;
  tradesLoaded = false;
  tradeQuery.pageNum = 1;
  tradeTotal.value = 0;
  tradePending.value = false;
  liveTrades.value = [];
  tradeLoading.value = false;
  if (!keepAccount) protectionOrders.value = [];
  protectionLoaded.value = false;
  lastProtectionReadAt = 0;
  protectionLoading.value = false;
  protectionError.value = '';
  protectionRevision = 0;
  protectionChanges.clear();
  lastProtectionEvents.clear();
  accountStream?.close();
  closeMarketStream();
  marketStreamKey = '';
  if (accountRetryTimer) clearTimeout(accountRetryTimer);
  accountRetryTimer = undefined;
  accountRetryCount = 0;
  if (retryTimer) clearTimeout(retryTimer);
  clearDeferredPositionRetry();
  clearPurposeRefresh();
  if (hydrationTimer) clearTimeout(hydrationTimer);
  hydrationTimer = undefined;
  hydrationUrgent = false;
  hydrationBalanceNeeded = false;
  hydrationUrgentStartedAt = 0;
  hydrationBalance.reset();
  hydrationPending = false;
  hydrationPositionRevisionFloor = Number.MAX_SAFE_INTEGER;
  hydrationLastStartedAt = 0;
  accountRevision = 0;
  if (!keepAccount) {
    positionRevision = 0;
    positionEventChanges.clear();
  }
  lastOrderEvents.clear();
  ordersError.value = '';
  tradesError.value = '';
  const baselineDay = shanghaiDateKey(now.value);
  if (!keepAccount || dailyBaselineDay.value !== baselineDay) dailyAccountBaseline.value = null;
  dailyBaselineDay.value = baselineDay;
  dailyBaselineRequest++;
  if (dailyBaselineRefreshTimer) clearTimeout(dailyBaselineRefreshTimer);

  captureChartViewport();
  price.value = undefined;
  if (!keepAccount) {
    positions.value = [];
    account.value = undefined;
    positionHistories.value = [];
    instances.value = [];
    positionMarketMarks.value = new Map();
  }
  accountSnapshotAvailable.value = false;
  orders.value = [];
  trades.value = [];
  renderOverlays();

  const marketRequest = loadMarketData(id, generation, signal, keepAccount);
  if (!id) {
    await marketRequest;
    return;
  }
  const accountRequest = loadAccountData(id, generation, signal);
  connectAccountStream();
  if (activeTab.value === 'orders') {
    void loadOpenOrders();
  } else if (activeTab.value === 'trades') {
    void loadTrades();
  }

  await Promise.all([marketRequest, accountRequest]);
}
function scheduleCredentialRetry() {
  if (!terminalForeground || credentialRetryTimer) return;
  credentialRetryTimer = setTimeout(() => {
    credentialRetryTimer = undefined;
    if (terminalForeground && !credentialCatalogReady.value) void refresh();
  }, 5000);
}

function ensureTerminalCredentials(): Promise<boolean> {
  if (credentialCatalogReady.value) return Promise.resolve(true);
  if (!credentialCatalogRequest) {
    credentialCatalogRequest = listCredential({ pageNum: 1, pageSize: 100 }).then(response => {
      if (!Array.isArray(response.data?.rows)) throw new Error('交易账户响应无效');
      credentials.value = response.data.rows;
      credentialCatalogReady.value = true;
      (chart.value as any)?.setTimezone?.(getQuantTimeZone());
      if (!credentialId.value && credentials.value.length) credentialId.value = credentials.value[0].id;
      return true;
    }).catch(() => {
      scheduleCredentialRetry();
      return false;
    }).finally(() => { credentialCatalogRequest = undefined; });
  }
  return credentialCatalogRequest;
}

function loadTerminalStrategies() {
  if (strategyCatalogReady || strategyCatalogRequest) return;
  strategyCatalogRequest = listStrategies({ pageNum: 1, pageSize: 100 }).then(response => {
    if (!Array.isArray(response.data?.rows)) return;
    strategies.value = response.data.rows;
    strategyCatalogReady = true;
  }).catch(() => undefined).finally(() => { strategyCatalogRequest = undefined; });
}

async function refresh() {
  if (!terminalForeground) return;
  const requestId = ++refreshRequest;
  loading.value = true;
  try {
    void loadTerminalStrategies();
    if (!await ensureTerminalCredentials() || !terminalForeground || requestId !== refreshRequest) return;
    if (!credentialId.value && credentials.value.length) credentialId.value = credentials.value[0].id;
    await loadData();
  } catch (e: any) {
    streamStatus.value = 'ERROR';
    ElMessage.error(e?.message || '行情或账户数据加载失败');
  } finally {
    if (requestId === refreshRequest) {
      loading.value = false;
      if (accountRefreshPending) {
        accountRefreshPending = false;
        void refreshAccountData();
      }
    }
  }
}

// ==================== 交易操作 ====================
async function confirmAction(title: string, message: string, action: () => Promise<any>) {
  await ElMessageBox.confirm(message, title, {
    type: 'warning',
    confirmButtonText: '确认执行',
    cancelButtonText: '取消'
  });
  await action();
  ElMessage.success('操作已提交');
  await refreshAccountData();
}

async function refreshStrategyInstances(id = credentialId.value, signal?: AbortSignal) {
  if (!id) return [];
  const generation = dataGeneration;
  const token = instanceReads.begin();
  // Action verification deliberately uses its captured account without the ordinary refresh abort signal.
  const rows = await readTerminalPages(pageNum => listStrategyInstances({ pageNum, pageSize: 100, credentialId: id }, signal), signal);
  if (generation === dataGeneration && !signal?.aborted && String(credentialId.value) === String(id)) {
    if (instanceReads.accept(token)) instances.value = rows;
    return instances.value;
  }
  return rows;
}

async function toggleStrategyInstance(item: StrategyInstanceVO, enabled: boolean) {
  if (item.id === undefined || item.strategyId === undefined) {
    ElMessage.error('缺少策略或实例标识，无法切换实例状态');
    return;
  }
  if (enabled && !item.strategyEnabled) {
    ElMessage.warning('请先开启策略，再启动策略实例');
    return;
  }
  const actionCredentialId = credentialId.value;
  if (!actionCredentialId) return;
  const key = String(item.id);
  if (strategyInstanceToggling.value.has(key)) return;
  strategyInstanceToggling.value.add(key);
  try {
    await ElMessageBox.confirm(
      `${item.accountName || '-'} · ${item.symbol || symbol.value} · ${item.strategyName || '策略实例'}`,
      enabled ? '启动策略实例' : '停止策略实例',
      { type: 'warning', confirmButtonText: '确认执行', cancelButtonText: '取消' }
    );
    if (enabled) await startStrategyInstance(item.strategyId, item.id);
    else await stopStrategyInstance(item.strategyId, item.id);
    if (enabled) {
      let latest: StrategyInstanceVO | undefined;
      for (let attempt = 0; attempt < 10; attempt += 1) {
        await new Promise(resolve => setTimeout(resolve, 500));
        const rows = await refreshStrategyInstances(actionCredentialId);
        latest = rows.find(row => String(row.id) === key);
        if (latest?.runtimeActive) break;
      }
      ElMessage.success(latest?.runtimeActive ? '策略实例已启动' : '启动请求已提交，实例正在等待运行租约');
    } else {
      await refreshStrategyInstances(actionCredentialId);
      ElMessage.success('策略实例已停止');
    }
  } catch (error: any) {
    if (error !== 'cancel' && error !== 'close') {
      ElMessage.error(queryError(error, enabled ? '策略实例启动失败' : '策略实例停止失败'));
      await refreshStrategyInstances(actionCredentialId).catch(() => undefined);
    }
  } finally {
    strategyInstanceToggling.value.delete(key);
  }
}

async function selectRowSymbol(row: { symbol?: string }) {
  if (!row?.symbol) return;
  await switchChartContext(row.symbol, interval.value);
}

function cancel(row: unknown) {
  const order = row as OrderSnapshot;
  if (!credentialId.value) return;
  const data: CancelOrderForm = {
    credentialId: credentialId.value,
    symbol: order.symbol,
    orderId: order.orderId,
    clientOrderId: order.clientOrderId,
    idempotencyKey: idempotency()
  };
  confirmAction('确认撤单', `${order.symbol} ${order.side} ${order.originalQuantity} @ ${formatQuantPrice(order.symbol, order.price)}`, () =>
    cancelOrder(data)
  );
}

function close(row: unknown) {
  if (!accountSnapshotAvailable.value) return;
  const position = row as PositionSnapshot;
  if (!credentialId.value) return;
  const quantity = exactCloseQuantity(position.quantity);
  if (!quantity) return;
  const closeSide =
    position.side === 'SHORT' || (position.side === 'BOTH' && position.quantity.trim().startsWith('-'))
      ? 'BUY'
      : 'SELL';
  const data: ClosePositionForm = {
    credentialId: credentialId.value,
    symbol: position.symbol,
    side: closeSide,
    positionSide: position.side,
    quantity,
    idempotencyKey: idempotency()
  };
  const generation = dataGeneration;
  confirmAction('确认平仓', `${position.symbol} ${directionLabel(position)} ${quantity}`, async () => {
    await closePosition(data);
    await waitForPositionClosed(position.symbol, data.credentialId, generation);
  });
}

async function waitForPositionClosed(positionSymbol: string, expectedCredentialId: string | number, generation: number) {
  const current = () => terminalForeground && generation === dataGeneration && String(credentialId.value) === String(expectedCredentialId);
  if (!current()) return;
  const maxAttempts = 12;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 500));
    try {
      if (!current()) return;
      const snapshotPositionRevision = positionRevision;
      const read = positionReads.begin();
      const response = await listTerminalPositions(expectedCredentialId, positionSymbol, dataRequestController?.signal);
      if (!current()) return;
      if (!positionReads.accept(read)) continue;
      positions.value = mergePositionSymbolSnapshot(
        positions.value,
        response.data || [],
        positionSymbol,
        positionEventChanges,
        snapshotPositionRevision
      );
      renderOverlays();
      const remaining = positions.value.some(item => {
        const quantitySign = compareDecimal(item.quantity, '0');
        return item.symbol.toUpperCase() === positionSymbol.toUpperCase() && (quantitySign === 1 || quantitySign === -1);
      });
      if (!remaining) return;
    } catch {
      // 保留当前持仓显示，等待 SSE 或后续刷新确认，避免网络短暂失败导致误清空。
    }
  }
}

// ==================== 生命周期钩子 ====================
let clock: ReturnType<typeof setInterval> | undefined;
let positionReconcileTimer: ReturnType<typeof setInterval> | undefined;
let positionReconcileRequest = 0;
let positionReconcileRunning = false;
let instanceStatusRefreshRunning = false;

async function reconcileStrategyInstances() {
  const id = credentialId.value;
  if (!terminalForeground || !id || instanceStatusRefreshRunning) return;
  instanceStatusRefreshRunning = true;
  try {
    await refreshStrategyInstances(id, dataRequestController?.signal);
  } catch {
    // Keep the last verified rows until the next local status refresh.
  } finally {
    instanceStatusRefreshRunning = false;
  }
}

async function reconcilePositionsFromExchange() {
  const id = credentialId.value;
  if (!terminalForeground || !id || !accountSnapshotAvailable.value || positionReconcileRunning) return;
  const generation = dataGeneration;
  const request = ++positionReconcileRequest;
  const snapshotRevision = positionRevision;
  const read = positionReads.begin();
  positionReconcileRunning = true;
  try {
    const response = await listTerminalPositions(id, undefined, dataRequestController?.signal);
    if (generation !== dataGeneration || request !== positionReconcileRequest || !accountSnapshotAvailable.value || !positionReads.accept(read)) return;
    positions.value = mergePositionSnapshots(response.data || [], positionEventChanges, snapshotRevision);
    if (positions.value.length && Date.now() - lastProtectionReadAt >= PROTECTION_RECHECK_MS) {
      void loadProtectionOrders(true);
    }
    renderOverlays();
  } catch {
    // 校准失败不清空已确认持仓，等待下一轮或私有流事件恢复。
  } finally {
    positionReconcileRunning = false;
  }
}

/** Resume the same cached account/chart without resetting pagination, rows or chart state. */
async function resumeCachedTerminal() {
  const id = credentialId.value;
  if (id == null || loadedAccountKey !== String(id) || chartDataSymbol !== symbol.value ||
      chartDataInterval !== interval.value) {
    await refresh();
    return;
  }
  dataRequestController?.abort();
  const controller = new AbortController();
  dataRequestController = controller;
  const signal = controller.signal;
  const generation = ++dataGeneration;
  const request = ++symbolRequest;
  const marketSymbol = symbol.value;
  const marketInterval = interval.value;
  const mode = selectedMarketRunMode();
  const before = new Map(klines.value.map(row => [Date.parse(row.openTime), row]));
  const limit = resumeKlineLimit(marketInterval, klines.value.at(-1)?.openTime, Date.now());
  accountSyncPending.value = true;
  accountSnapshotAvailable.value = false;
  ordersLoaded = false;
  ordersLoading = false;
  tradesLoaded = false;
  tradeLoading.value = false;
  protectionLoading.value = false;
  protectionLoaded.value = false;
  protectionRechecking.value = true;
  ++protectionRequest;
  ++ordersRequest;
  ++tradeRequest;
  accountRetryCount = 0;
  connectAccountStream();
  connect();
  // Fresh account/position/protection facts remain mandatory before close actions.
  void loadAccountData(id, generation, signal, true, false);
  if (activeTab.value === 'orders') void loadOpenOrders(true);
  else if (activeTab.value === 'trades') void loadTrades(true);
  try {
    const response = await listRealtimeKlines(marketSymbol, marketInterval, limit, mode, signal);
    if (!terminalForeground || signal.aborted || generation !== dataGeneration || request !== symbolRequest ||
        marketSymbol !== symbol.value || marketInterval !== interval.value || mode !== selectedMarketRunMode()) return;
    const merged = mergeResumedKlines(klines.value, before, response.data || []);
    const previousBars = chart.value?.getDataList() || [];
    const bars = toChart(merged);
    const equalBar = (a: KLineData, b: KLineData) => a.timestamp === b.timestamp && a.open === b.open &&
      a.high === b.high && a.low === b.low && a.close === b.close && a.volume === b.volume && a.turnover === b.turnover;
    klines.value = merged;
    // The live callback accepts only last-bar updates/appends; earlier corrections require a data-only reset.
    if (previousBars.length && bars.length >= previousBars.length && previousBars.slice(0, -1).every((bar, i) => equalBar(bar, bars[i])) &&
        bars[previousBars.length - 1].timestamp === previousBars.at(-1)?.timestamp && updateChartBar) {
      const tail = previousBars.length - 1;
      if (!equalBar(previousBars[tail], bars[tail])) updateChartBar(bars[tail]);
      bars.slice(tail + 1).forEach(bar => updateChartBar?.(bar));
    } else {
      captureChartViewport();
      chart.value?.resetData();
      restoreChartViewport();
    }
    renderOverlays();
  } catch {
    // A gap repair can fail independently of the live stream. Keep the cached chart instead of clearing it.
  }
}

function syncTerminalForeground() {
  const foreground = terminalActive && !document.hidden;
  if (foreground === terminalForeground) return;
  terminalForeground = foreground;
  if (foreground) {
    void loadTerminalStrategies();
    void resumeCachedTerminal();
    if (slopePanelVisible.value) {
      if (slopeRows.value.length) connectSlopeStream();
      else void openSlopePanel();
    }
    return;
  }

  // A cached or hidden terminal must not keep HTTP/1.1 connections or background reads alive.
  if (credentialRetryTimer) clearTimeout(credentialRetryTimer);
  credentialRetryTimer = undefined;
  if (displayOnlySnapshot.value) cachedFunds.value = undefined;
  displayOnlySnapshot.value = undefined;
  dataGeneration++;
  refreshRequest++;
  dataRequestController?.abort();
  symbolSwitchController?.abort();
  slopeLoadGeneration++;
  slopeLoadController?.abort();
  loading.value = false;
  chartLoading.value = false;
  if (accountSnapshotAvailable.value) cachedFunds.value = { pnl: currentUnrealizedPnl.value, equity: currentAccountEquity.value, dailyReturn: dailyReturnRate.value };
  accountSyncPending.value = !!cachedFunds.value;
  accountSnapshotAvailable.value = false;
  closeMarketStream();
  accountStream?.close();
  accountStream = undefined;
  closeSlopeStream(false);
  if (accountRetryTimer) clearTimeout(accountRetryTimer);
  accountRetryTimer = undefined;
  clearPurposeRefresh();
  if (hydrationTimer) clearTimeout(hydrationTimer);
  hydrationTimer = undefined;
  hydrationUrgent = false;
  hydrationBalanceNeeded = false;
  hydrationUrgentStartedAt = 0;
  hydrationBalance.reset();
  hydrationPending = false;
  positionHistoryRefreshPending = false;
  if (dailyBaselineRefreshTimer) clearTimeout(dailyBaselineRefreshTimer);
  clearDeferredPositionRetry();
}

onMounted(() => {
  // Initial data loading starts once credentials arrive; activation only resumes a paused page.
  terminalActive = true;
  terminalForeground = !document.hidden;
  document.addEventListener('visibilitychange', syncTerminalForeground);
  clock = setInterval(() => (now.value = Date.now()), 1000);
  positionReconcileTimer = setInterval(() => {
    if (!terminalForeground) return;
    void loadTerminalStrategies();
    if (!credentialCatalogReady.value) {
      if (!loading.value && !credentialRetryTimer) void refresh();
      return;
    }
    if (credentialId.value && (!accountSnapshotAvailable.value || !account.value)) {
      // If the initial strict verification failed, the usual reconciliation guard cannot recover it.
      if (!loading.value && !positionReconcileRunning) void refreshAccountData();
      return;
    }
    void reconcilePositionsFromExchange();
    void reconcileStrategyInstances();
  }, 30000);
  if (chartRef.value) {
    chart.value = init(chartRef.value, { timezone: getQuantTimeZone() });
    resizeObserver = new ResizeObserver(resizeChart);
    resizeObserver.observe(chartRef.value);
  }

  void refresh();
  void searchSymbols('').catch(() => undefined);
});

onDeactivated(() => {
  terminalActive = false;
  syncTerminalForeground();
  captureChartViewport();
});

onActivated(() => {
  terminalActive = true;
  syncTerminalForeground();
  // 切回时，等待 DOM 排版稳定后执行 resize 与视口恢复
  void nextTick(() => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resizeChart();
        restoreChartViewport();
      });
    });
  });
});

onBeforeUnmount(() => {
  terminalActive = false;
  syncTerminalForeground();
  document.removeEventListener('visibilitychange', syncTerminalForeground);
  dataGeneration++;
  slopeLoadGeneration++;
  slopeLoadController?.abort();
  slopeLoadController = undefined;
  symbolSwitchController?.abort();
  symbolSwitchController = undefined;
  dataRequestController?.abort();
  dataRequestController = undefined;
  symbolSearchGeneration++;
  symbolSearchController?.abort();
  symbolSearchController = undefined;
  hydrationPending = false;
  clearPurposeRefresh();
  if (hydrationTimer) clearTimeout(hydrationTimer);
  marketStreams.forEach(connection => connection.close());
  marketStreams = [];
  accountStream?.close();
  closeSlopeStream();
  updateChartBar = undefined;
  if (retryTimer) clearTimeout(retryTimer);
  if (accountRetryTimer) clearTimeout(accountRetryTimer);
  clearDeferredPositionRetry();
  resizeObserver?.disconnect();
  if (clock) clearInterval(clock);
  if (positionReconcileTimer) clearInterval(positionReconcileTimer);
  positionReconcileRequest++;
  if (dailyBaselineRefreshTimer) clearTimeout(dailyBaselineRefreshTimer);
  if (chart.value) {
    chart.value.removeOverlay();
    dispose(chart.value);
  }
});
</script>
<style lang="scss" scoped>
@use '@/assets/styles/components/page-shell' as pageShell;
@include pageShell.table-crud-page;
// Terminal is a continuously updating workspace; cached route entry must not fade the entire view.
.quant-terminal-page { animation: none !important; }
.overview-sync-status { margin-left: auto; color: var(--el-text-color-secondary); font-size: 12px; }
.table-card {
  margin-top: 12px;
}
// Element Plus hides the horizontal scrollbar until hover by default.
// Reserve a small lane below the last row only when columns actually overflow.
:deep(.terminal-data-table.el-table--scrollable-x .el-table__body-wrapper .el-scrollbar__view) {
  padding-bottom: 10px;
}
.section-head,
.terminal-overview {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.terminal-overview {
  gap: 18px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.account-control,
.market-overview,
.market-identity,
.market-price {
  display: flex;
  align-items: center;
}
.account-control {
  flex: 0 0 auto;
  //gap: 10px;
}
.account-control .el-select {
  width: 160px;
}
.overview-label,
.section-head span,
.toolbar-label {
  margin-left: 10px;
  color: var(--el-text-color-secondary);
}
.section-head > span {
  font-size: 12px;
}
.period-control {
  display: flex;
  align-items: center;

  /* 1. 作用在每一个按钮上 */
  :deep(.control-group-item) {

    /* 统一宽度，默认直角 */
    .el-radio-button__inner {
      width: 55px;
      //padding: 8px 0; /* 确保文字居中 */
      border-radius: 0 !important;
    }

    /* 拦截选中状态，防止选中后变成四个圆角 */
    &.is-active .el-radio-button__inner,
    .el-radio-button__original-radio:checked + .el-radio-button__inner {
      border-radius: 0 !important;
    }

    /* 2. 第一个按钮：左侧圆角 */
    &:first-child {
      .el-radio-button__inner {
        border-radius: 5px 0 0 5px !important;
      }
      /* 选中时的左圆角 */
      &.is-active .el-radio-button__inner,
      .el-radio-button__original-radio:checked + .el-radio-button__inner {
        border-radius: 5px 0 0 5px !important;
      }
    }

    /* 3. 最后一个按钮：右侧圆角 */
    &:last-child {
      .el-radio-button__inner {
        border-radius: 0 5px 5px 0 !important;
      }
      /* 选中时的右圆角 */
      &.is-active .el-radio-button__inner,
      .el-radio-button__original-radio:checked + .el-radio-button__inner {
        border-radius: 0 5px 5px 0 !important;
      }
    }
  }
}
.overview-label {
  font-size: 14px;
}
.el-button {
  margin-left: 0;
}
.market-overview {
  flex: 1;
  justify-content: space-between;
  min-width: 0;
  gap: 16px;
}
.market-identity {
  gap: 10px;
  min-width: 0;
}
.market-identity b {
  font-size: 20px;
}
.market-identity span,
.market-price span {
  color: var(--el-text-color-secondary);
}
.market-price {
  gap: 8px;
}
.market-price strong {
  font-size: 18px;
}
.price-positive {
  color: var(--el-color-success);
}
.price-muted {
  color: var(--el-text-color-secondary);
}
.chart-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 0 0 10px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.toolbar-control {
  display: flex;
  align-items: center;
  gap: 6px;
}
.toolbar-label {
  margin-right: 2px;
  color: var(--el-text-color-secondary);
  font-size: 14px;
}
.chart-symbol-select {
  width: 160px;
}
.indicator-control :deep(.indicator-button) {
  width: 48px;
  padding-right: 4px;
  padding-left: 4px;
}

.indicator-dropdown-caret {
  margin-left: 3px;
  font-size: 11px;
}

.indicator-dropdown-option {
  display: flex;
  align-items: center;
  min-width: 72px;
}

.indicator-dropdown-check {
  display: inline-block;
  width: 18px;
  color: var(--el-color-primary);
  font-weight: 700;
}
.toolbar-divider {
  width: 1px;
  height: 18px;
  margin: 0 5px;
  background: var(--el-border-color-lighter);
}
.chart-countdown {
  margin-left: auto;
  color: var(--el-color-danger);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.chart-countdown strong {
  color: var(--el-color-danger);
}
.protection-legend {
  //display: contents;
  margin-left: auto;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  white-space: nowrap;
}
.protection-legend .take-profit {
  color: #67c23a;
}
.protection-legend .stop-loss {
  color: #e6a23c;
}
.terminal-workspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0;
  align-items: start;
  transition: grid-template-columns 0.24s ease, gap 0.24s ease;
}
.terminal-main {
  min-width: 0;
  overflow: hidden;
}
.terminal-workspace.is-slope-open {
  grid-template-columns: minmax(0, 1fr) minmax(0, 400px);
  gap: 12px;
}
.slope-panel {
  display: none;
  box-sizing: border-box;
  width: 100%;
  max-width: none;
  min-width: 0;
  max-height: calc(100vh - 32px);
  padding: 12px;
  overflow: auto;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
  background: var(--el-bg-color);
  opacity: 0;
  visibility: hidden;
  transform: translateX(12px);
  transition: opacity 0.2s ease, transform 0.24s ease, visibility 0.24s;
}
.terminal-workspace.is-slope-open .slope-panel {
  display: block;
  opacity: 1;
  visibility: visible;
  transform: translateX(0);
}
.slope-data-source {
  display: block;
  color: var(--el-text-color-secondary);
  font-size: 11px;
  line-height: 1.3;
}
.slope-status-icon {
  margin-left: 4px;
  vertical-align: middle;
  font-size: 14px;
  cursor: help;
}
.slope-cached-value { color: var(--el-text-color-secondary); }
.slope-status-runtime { color: var(--el-color-success); }
.slope-status-monitor { color: var(--el-color-primary); }
.slope-status-fallback { color: var(--el-color-warning); }
.slope-status-waiting { color: var(--el-text-color-secondary); }
.slope-status-unavailable { color: var(--el-color-danger); }
.slope-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}
.slope-floating-button {
  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 1000;
  width: 52px;
  height: 52px;
  box-shadow: var(--el-box-shadow-light);
}
.slope-strategy-select {
  width: 100%;
  margin-bottom: 12px;
}
.slope-load-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
  color: var(--el-color-warning);
  font-size: 12px;
}
.slope-ma-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  line-height: 1.4;
}
.slope-ma-values {
  display: flex;
  gap: 8px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.slope-ma-direction {
  font-weight: 700;
}
.slope-ma-up {
  color: var(--el-color-success);
}
.slope-ma-down {
  color: var(--el-color-danger);
}
.slope-table {
  width: 100%;
  :deep(.slope-row-danger) {
    --el-table-tr-bg-color: var(--el-color-danger-light-9);
    --el-table-row-hover-bg-color: var(--el-color-danger-light-8);
    color: var(--el-color-danger);
  }
  :deep(.slope-row-warning) {
    --el-table-tr-bg-color: var(--el-color-warning-light-9);
    --el-table-row-hover-bg-color: var(--el-color-warning-light-8);
    color: var(--el-color-warning);
  }
  :deep(.slope-row-danger.el-table__row--striped td.el-table__cell),
  :deep(.slope-row-warning.el-table__row--striped td.el-table__cell) {
    background: var(--el-table-tr-bg-color);
  }
}
.strategy-select {
  width: 100%;
  margin-bottom: 12px;
}
.symbol-option.favorite {
  color: var(--el-color-warning);
  font-weight: 600;
}
.period-button {
  min-width: 38px;
}
.chart-head b {
  font-size: 16px;
}
.kline-chart {
  height: 590px;
}
.source-bar {
  padding: 10px 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  border-top: 1px solid var(--el-border-color-lighter);
}
.chart-layout {
  margin-top: 10px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  gap: 12px;
  align-items: stretch;
}
.chart-main {
  min-width: 0;
}
.chart-main :deep(.el-card__body) {
  padding: 12px;
}
.chart-side {
  display: flex;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  gap: 12px;
}
.side-card {
  margin: 0;
}
.account-card {
  overflow: hidden;
  height: 260px;

  :deep(.el-card__body){
    height: 200px;
    overflow-y: hidden;
  }
}
.strategy-side-card {
  //flex: 1;
  min-height: 0;
  overflow: hidden;
  height: 420px;
}
.strategy-side-card :deep(.el-card__body) {
  min-height: 0;
  overflow-y: auto;
}
.fund > strong {
  display: block;
  font-size: 24px;
  margin-bottom: 4px;
}
.fund > span {
  color: var(--el-text-color-secondary);
}
.fund-stale {
  display: block;
  margin-top: 8px;
  color: var(--el-color-warning);
  font-size: 12px;
}
.fund-baseline {
  margin-top: 6px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.fund dl {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  column-gap: 16px;
  row-gap: 10px;
  margin: 18px 0 0;
}
.fund dt {
  min-width: 0;
  color: var(--el-text-color-secondary);
}
.fund dd {
  margin: 0;
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.fund-positive {
  color: var(--el-color-success);
}
.fund-negative {
  color: var(--el-color-danger);
}
.strategy-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: flex-end;
}

.strategy-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 10px;
}
.strategy {
  //display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}
.strategy p {
  display: flex;
  align-items: center;
  margin: 4px 0;
  color: var(--el-text-color-secondary);
}
.strategy p .strategy-symbol-toggle {
  margin-left: auto;
  flex-shrink: 0;
}
.strategy small {
  display: block;
  margin: 4px 0;
  color: var(--el-text-color-secondary);
}
@media (max-width: 1100px) {
  .chart-layout {
    grid-template-columns: minmax(0, 1fr) 280px;
  }
}
@media (max-width: 1280px) {
  .terminal-workspace,
  .terminal-workspace.is-slope-open {
    display: block;
  }
  .slope-panel {
    position: fixed;
    top: 12px;
    right: 12px;
    bottom: 12px;
    z-index: 1100;
    width: min(400px, 100vw);
    max-width: none;
    max-height: none;
    box-shadow: var(--el-box-shadow-dark);
    opacity: 1;
    transform: translateX(calc(100% + 24px));
  }
  .terminal-workspace.is-slope-open .slope-panel {
    display: block;
    visibility: visible;
    transform: translateX(0);
  }
}
@media (max-width: 768px) {
  .terminal-overview {
    align-items: flex-start;
    flex-direction: column;
  }
  .market-overview {
    width: 100%;
  }
  .chart-layout {
    grid-template-columns: 1fr;
  }
  .chart-side {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .kline-chart {
    height: 420px;
  }
}
@media (max-width: 560px) {
  .market-overview,
  .market-identity,
  .market-price {
    align-items: flex-start;
    flex-direction: column;
  }
  .symbol-control,
  .period-control,
  .indicator-control {
    width: 100%;
  }
  .chart-symbol-select {
    flex: 1;
  }
  .chart-countdown {
    margin-left: 0;
  }
  .chart-side {
    grid-template-columns: 1fr;
  }
}
</style>
