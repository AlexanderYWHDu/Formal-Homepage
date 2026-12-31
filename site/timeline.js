// The timeline at the bottom. It reads its entries from the page: every element with data-row and data-start.
//   data-row    which line it belongs to. Lines appear in the order given by data-rows on the chart
//   data-start  2026-09 or 2026-09-27
//   data-end    the same, or "now" for work that is still going on. Without it, the end is the start
//   data-label  the name on the chart
// Each entry is drawn as the response of a spring: it swings while the work goes on and settles after its end.
(() => {
  const chart = document.getElementById('chart')
  const canvas = document.getElementById('signal')
  const strip = chart.parentElement
  const c = canvas.getContext('2d')
  const css = getComputedStyle(document.documentElement)
  const color = (name) => css.getPropertyValue(name).trim()

  const ROW = 84 // px
  const FIRST = 62 // px, middle of the first line
  const AXIS = 30 // px, room for the dates below
  const SWING = 21 // px
  const PERIOD = 0.17 // months
  const SETTLING = 0.42 // months
  const MIN_MONTH = 34 // px. When the years no longer fit, the chart scrolls
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

  /** Months since the year 0, with the day as a fraction. */
  function toMonths(text) {
    const [year, month, day = 1] = text.split('-').map(Number)
    return 12 * year + month - 1 + (day - 1) / 31
  }

  const today = new Date()
  const now = 12 * today.getFullYear() + today.getMonth() + today.getDate() / 31

  const rows = chart.dataset.rows.split(',').map((name) => ({ name: name.trim(), entries: [] }))
  for (const element of document.querySelectorAll('[data-row]')) {
    const { row, start, end = start, label } = element.dataset
    const line = rows.find(({ name }) => name === row)
    if (!line) {
      console.error(`Timeline: there is no line called "${row}". Lines: ${chart.dataset.rows}`)
      continue
    }
    const ongoing = end === 'now'
    line.entries.push({ id: element.id, label, start: toMonths(start), end: ongoing ? Infinity : toMonths(end) })
  }
  const all = rows.flatMap(({ entries }) => entries)
  const first = Math.floor(Math.min(...all.map(({ start }) => start))) - 1
  let hovered = null
  let width, height, left, right

  const xOf = (month) => left + ((month - first) / (now - first)) * (right - left)
  const yOf = (row) => FIRST + row * ROW

  function swing({ start, end }, month) {
    if (month < start) return 0
    return Math.sin((2 * Math.PI * (month - start)) / PERIOD) * Math.exp(-Math.max(0, month - end) / SETTLING)
  }

  // ---- Names, links and dates

  const names = document.createElement('div')
  names.className = 'names'
  chart.append(names)
  rows.forEach((row, i) => {
    const name = document.createElement('span')
    name.textContent = row.name
    name.style.top = `${yOf(i)}px`
    names.append(name)
    row.entries.sort((a, b) => a.start - b.start)
    for (const entry of row.entries) {
      const link = document.createElement('a')
      link.className = 'event'
      link.href = `#${entry.id}`
      link.textContent = entry.label
      const hover = (value) => () => { hovered = value; draw() }
      link.addEventListener('pointerenter', hover(entry))
      link.addEventListener('focus', hover(entry))
      link.addEventListener('pointerleave', hover(null))
      link.addEventListener('blur', hover(null))
      chart.append(link)
      entry.link = link
    }
  })

  const span = now - first
  const every = [3, 6, 12].find((n) => span / n <= 9) ?? 24
  const ticks = []
  for (let month = first; month < now; month++) {
    if (month !== first && (month - first) % every) continue
    const element = document.createElement('span')
    element.className = 'date'
    const year = Math.floor(month / 12)
    const newYear = !ticks.length || year !== Math.floor(ticks[ticks.length - 1].month / 12)
    element.textContent = MONTHS[month % 12] + (newYear ? ` ${year}` : '')
    chart.append(element)
    ticks.push({ month, element })
  }

  function layout() {
    left = names.offsetWidth
    chart.style.minWidth = `${left + span * (strip.clientWidth < 700 ? 58 : MIN_MONTH)}px`
    height = FIRST + (rows.length - 1) * ROW + SWING + 8 + AXIS
    chart.style.height = `${height}px`
    width = chart.clientWidth
    right = width - 2
    const ratio = Math.min(devicePixelRatio || 1, 2)
    canvas.width = width * ratio
    canvas.height = height * ratio
    c.setTransform(ratio, 0, 0, ratio, 0, 0)

    rows.forEach(({ entries }, i) => {
      // From the last to the first: a name that would run into the next one moves one line up
      let next = { from: right, raised: true }
      for (const { link, start } of [...entries].reverse()) {
        const size = link.offsetWidth
        const from = Math.min(xOf(start) - 4, right - size)
        const raised = from + size > next.from && !next.raised
        link.style.left = `${from}px`
        link.style.top = `${yOf(i) - (raised ? 65 : 47)}px`
        next = { from, raised }
      }
    })
    for (const { month, element } of ticks) {
      element.style.left = `${xOf(month)}px`
      element.hidden = xOf(month) + element.offsetWidth > width
    }
    draw()
  }

  // ---- The lines

  function drawTrace(entries, y, from, to) {
    c.beginPath()
    for (let x = from; x <= to; x += 0.5) {
      const month = first + ((x - left) / (right - left)) * (now - first)
      c.lineTo(x, y - SWING * entries.reduce((sum, entry) => sum + 0.8 * swing(entry, month), 0))
    }
    c.stroke()
  }

  function draw() {
    c.clearRect(0, 0, width, height)
    c.fillStyle = color('--grid')
    for (const { month } of ticks) c.fillRect(Math.round(xOf(month)), 0, 1, height - AXIS)
    c.lineJoin = 'round'
    rows.forEach(({ entries }, i) => {
      c.strokeStyle = color('--ink')
      c.lineWidth = 1.2
      drawTrace(entries, yOf(i), left, right)
      if (!entries.includes(hovered)) return
      c.strokeStyle = color('--pen')
      c.lineWidth = 2.2
      drawTrace(entries, yOf(i), xOf(hovered.start), Math.min(right, xOf(hovered.end + 4 * SETTLING)))
    })
  }

  // Keep the names of the lines in view while the chart scrolls sideways
  const pin = () => { names.style.transform = `translateX(${strip.scrollLeft}px)` }
  strip.addEventListener('scroll', pin, { passive: true })
  addEventListener('resize', layout)
  document.fonts.ready.then(() => {
    layout()
    strip.scrollLeft = strip.scrollWidth
    pin()
  })
})()
