import type { CpvCqaAnalysis } from '@/types/quality-cpv'

const LEVEL_ADVICE: Record<string, string> = {
  优: '过程能力充足，波动远小于法定限度，可按现有监测频率持续确认。',
  良: '过程能力良好，批次间波动受控，继续保持现有工艺控制水平。',
  一般: '过程能力可接受，建议关注主要变异来源，防止能力进一步下滑。',
  需改进: '过程能力偏低，批次值接近限值边缘，建议排查变异来源并评估收紧工艺参数。',
  不足: '过程能力不足，存在超限风险，建议立即启动工艺调查并加严监测频率。',
}

function fmt(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return String(Math.round(value * 100) / 100)
}

export function buildAiParagraphs(analysis: CpvCqaAnalysis): string[] {
  if (!analysis.stats) {
    return [
      `「${analysis.cqa_name}」为定性符合性项目，不做趋势与过程能力分析。当前范围 ${analysis.batch_count} 批，结果见上方汇总表。`,
    ]
  }

  const stats = analysis.stats
  const values = analysis.series.filter((point) => point.value !== null).map((point) => point.value as number)
  const overInternal = analysis.series.filter((point) => point.judge === '超内控' || point.judge === '超法定')
  const overLegal = analysis.series.filter((point) => point.judge === '超法定')
  const unit = analysis.item.unit ?? ''

  const paragraphs: string[] = []
  paragraphs.push(
    `本次分析纳入 ${stats.sample_count} 批，项目「${analysis.item.name}」（${analysis.standard_code} 标准）。均值 ${fmt(stats.mean)} ${unit}，标准差 ${fmt(stats.std_dev)}，实测范围 ${fmt(stats.minimum)} ～ ${fmt(stats.maximum)} ${unit}。`,
  )

  const levelText = stats.grade && stats.grade !== '不评级' ? `评级「${stats.grade}」。${LEVEL_ADVICE[stats.grade] ?? ''}` : `不评级：${stats.grade_reason ?? '限值或样本不足'}。`
  paragraphs.push(
    `过程能力 Cp ${stats.cp === null ? '—（单侧限值不计算）' : fmt(stats.cp)}，Cpk ${fmt(stats.cpk)}。${levelText}`,
  )

  if (overInternal.length > 0) {
    paragraphs.push(
      `超出内控限 ${overInternal.length} 批（${overInternal.slice(0, 8).map((point) => point.batch_no).join('、')}${overInternal.length > 8 ? ' 等' : ''}），其中超法定标准 ${overLegal.length} 批。建议逐批回顾检验记录与生产条件。`,
    )
  } else {
    paragraphs.push(`范围内无超出内控限批次，超法定标准 0 批，批次一致性良好。`)
  }

  const trendText =
    stats.trend_direction === '平稳'
      ? '批次值围绕均值随机波动，未见明显漂移。'
      : stats.trend_direction === '上升'
        ? '批次值呈持续上行态势，建议排查该时段设备状态、环境条件与物料变更。'
        : '批次值呈持续下行态势，建议确认检验方法与工艺参数是否有调整。'
  paragraphs.push(`趋势方向：${stats.trend_direction}。${trendText}（数值样本 ${values.length} 个）`)

  return paragraphs
}

export function exportCqaReport(
  analysis: CpvCqaAnalysis,
  productName: string,
  filters: string,
  aiParagraphs?: string[],
): void {
  // 页面已生成 AI 文本时优先复用，保证报告与页面一致
  const paragraphs = aiParagraphs && aiParagraphs.length > 0 ? aiParagraphs : buildAiParagraphs(analysis)
  const stats = analysis.stats
  const chart = document.getElementById('cqa-chart-svg')
  const chartHtml = chart ? chart.outerHTML : ''

  const row = (key: string, value: string) => `<tr><td>${key}</td><td>${value}</td></tr>`
  const statRows = stats
    ? row('样本数量', `${stats.sample_count} 批`) +
      row('最小值', fmt(stats.minimum)) +
      row('最大值', fmt(stats.maximum)) +
      row('中位数', fmt(stats.median)) +
      row('平均值', fmt(stats.mean)) +
      row('标准差', fmt(stats.std_dev))
    : '<tr><td colspan="2">无数据</td></tr>'

  const capabilityRows = stats
    ? row('Cp', stats.cp === null ? '—' : fmt(stats.cp)) +
      row('Cpk', stats.cpk === null ? '—' : fmt(stats.cpk)) +
      row('评级', stats.grade ?? '不评级')
    : ''

  const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">
<title>持续工艺确认报告 · ${productName} · ${analysis.cqa_name}</title>
<style>
body{font-family:"PingFang SC","Microsoft YaHei",sans-serif;max-width:860px;margin:40px auto;padding:0 32px;color:var(--text-primary);font-size:13px;line-height:1.7}
h1{font-size:22px;border-bottom:3px solid var(--brand-primary);padding-bottom:10px}
h2{font-size:15px;margin-top:32px;color:var(--brand-primary)}
table{border-collapse:collapse;width:100%;margin-top:12px}
td,th{border:1px solid var(--border-default);padding:7px 12px;text-align:center}
th{background:var(--brand-tint)}
.meta{color:var(--text-secondary);font-size:12px}
svg{max-width:100%;border:1px solid var(--border-default);border-radius:8px;margin-top:12px}
.foot{margin-top:40px;padding-top:12px;border-top:1px solid var(--border-default);color:var(--text-tertiary);font-size:11px}
</style></head><body>
<h1>持续工艺确认报告</h1>
<p class="meta">品种：${productName} ｜ 质量标准：${analysis.standard_code} ｜ 考查项（CQA）：${analysis.cqa_name}<br>
子项：${analysis.item.name}${analysis.item.unit ? `（${analysis.item.unit}）` : ''} ｜ ${filters} ｜ 样本：${analysis.batch_count} 批</p>
<h2>一、描述性统计</h2><table><tr><th>指标</th><th>值</th></tr>${statRows}</table>
<h2>二、过程能力分析</h2><table><tr><th>指标</th><th>值</th></tr>${capabilityRows || '<tr><td colspan="2">定性项不计算</td></tr>'}</table>
<h2>三、趋势图</h2>${chartHtml}
<h2>四、趋势分析详情与改进建议</h2>${paragraphs.map((text) => `<p>${text}</p>`).join('')}
<div class="foot">导出时间：${new Date().toLocaleString('zh-CN')} ｜ 本报告由持续工艺确认平台自动生成，AI 分析内容需经质量人员复核后用于季度 CPV 汇总</div>
</body></html>`

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
  const anchor = document.createElement('a')
  anchor.href = URL.createObjectURL(blob)
  anchor.download = `持续工艺确认报告_${productName}_${analysis.cqa_name}_${analysis.standard_code}.html`
  anchor.click()
  URL.revokeObjectURL(anchor.href)
}
