// The car at the top of the page. My name is the only wall in its world, and it starts without a map:
// the lidar finds the letters, and hybrid A* plans on the part of the map that has been seen so far.
// First it drives around the name to map it. After that, a click sends it somewhere else,
// and Compare planners shows what A* and an RRT would have done on the same trip.
(() => {
  const box = document.getElementById('map')
  const canvas = document.getElementById('car')
  const c = canvas.getContext('2d')
  const heading = document.getElementById('name')
  const status = document.getElementById('status')
  const button = document.getElementById('go')
  const compareButton = document.getElementById('compare')
  const results = document.getElementById('planners')
  const MAPPING = status.textContent
  const READY = 'The map is done. Click anywhere to change where the car goes.'
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches

  const css = getComputedStyle(document.documentElement)
  const INK = css.getPropertyValue('--ink').trim()
  const PEN = css.getPropertyValue('--pen').trim()
  const OTHER = css.getPropertyValue('--other').trim()

  const CELL = 6 // px, size of a map cell
  const STEP = CELL * 1.6 // px, length of one arc in the search
  const HEADINGS = 32
  const CLEARANCE = 9 // px, how far the middle of the car stays from a wall
  const EDGE = 12 // px, how far it stays from the edge of the map
  const RAYS = 240
  const RANGE = 320 // px
  const SCAN_EVERY = 50 // ms
  const CAR_LENGTH = 28 // px
  const BRANCH = 26 // px, longest branch of the RRT

  let width, height, ratio, columns, rows, narrow, turningRadius
  let solid // the letters, one byte per pixel. Only the lidar and the check on a clicked spot may use it
  let room // distance to the real letters, per cell. Only for checking a clicked spot
  let known // cells where the lidar has met a wall
  let distance // distance to the nearest known wall, per cell
  let letters, ink, shade // layers: the whole name, the part that has been seen, and the space around known walls
  let car, path, position, trail, goals, scan
  let glow = 0 // brightness of the lidar, fades after the car stops
  let comparing = false
  let others = null // the routes of A* and the RRT for the current trip
  let mapping = true // until the first drive is over, clicks do nothing
  let frame = 0
  let lastTime = 0
  let lastScan = 0

  // ---- The map

  const cellAt = (x, y) => Math.floor(y / CELL) * columns + Math.floor(x / CELL)
  const inside = (x, y) => x > EDGE && y > EDGE && x < width - EDGE && y < height - EDGE
  const isFree = (x, y) => inside(x, y) && distance[cellAt(x, y)] > CLEARANCE
  const hasRoom = (x, y, margin) => inside(x, y) && room[cellAt(x, y)] > margin

  function createLayer() {
    const layer = document.createElement('canvas')
    layer.width = width * ratio
    layer.height = height * ratio
    layer.getContext('2d').scale(ratio, ratio)
    return layer
  }

  /** Draws the heading exactly where the page shows it. */
  function drawName(context) {
    const style = getComputedStyle(heading)
    const text = heading.firstChild
    const origin = box.getBoundingClientRect()
    const range = document.createRange()
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    if ('letterSpacing' in context) context.letterSpacing = style.letterSpacing
    context.fillStyle = INK
    for (const word of text.data.matchAll(/\S+/g)) {
      range.setStart(text, word.index)
      range.setEnd(text, word.index + word[0].length)
      const place = range.getBoundingClientRect()
      const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = context.measureText(word[0])
      context.fillText(word[0], place.left - origin.left, place.top - origin.top + (place.height - up - down) / 2 + up)
    }
  }

  function buildWorld() {
    width = box.clientWidth
    height = box.clientHeight
    ratio = Math.min(devicePixelRatio || 1, 2)
    narrow = width < 760
    turningRadius = narrow ? 22 : 36
    columns = Math.ceil(width / CELL)
    rows = Math.ceil(height / CELL)
    canvas.width = width * ratio
    canvas.height = height * ratio
    c.setTransform(ratio, 0, 0, ratio, 0, 0)

    const plain = document.createElement('canvas')
    plain.width = width
    plain.height = height
    const context = plain.getContext('2d', { willReadFrequently: true })
    drawName(context)
    const { data } = context.getImageData(0, 0, width, height)
    solid = new Uint8Array(width * height)
    const walls = new Uint8Array(columns * rows)
    for (let i = 0; i < solid.length; i++) {
      if (data[4 * i + 3] <= 110) continue
      solid[i] = 1
      walls[cellAt(i % width, Math.floor(i / width))] = 1
    }
    room = distancesTo(walls)
    known = new Uint8Array(columns * rows)
    distance = new Float32Array(columns * rows).fill(1e6)

    letters = createLayer()
    drawName(letters.getContext('2d'))
    ink = createLayer()
    shade = createLayer()
  }

  /** Distance from every cell to the nearest wall, in two sweeps over the grid. */
  function distancesTo(walls) {
    const out = Float32Array.from(walls, (wall) => (wall ? 0 : 1e6))
    const diagonal = CELL * Math.SQRT2
    const relax = (x, y, dx, dy, cost) => {
      const [a, b] = [x + dx, y + dy]
      if (a < 0 || b < 0 || a >= columns || b >= rows) return
      const i = y * columns + x
      out[i] = Math.min(out[i], out[b * columns + a] + cost)
    }
    const sweep = (x, y, sign) => {
      relax(x, y, -sign, 0, CELL)
      relax(x, y, 0, -sign, CELL)
      relax(x, y, -sign, -sign, diagonal)
      relax(x, y, sign, -sign, diagonal)
    }
    for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) sweep(x, y, 1)
    for (let y = rows - 1; y >= 0; y--) for (let x = columns - 1; x >= 0; x--) sweep(x, y, -1)
    return out
  }

  /** One turn of the lidar. Returns whether it met a wall that was not on the map yet. */
  function look() {
    const context = ink.getContext('2d')
    const reveal = narrow ? 9 : 17
    let found = false
    scan = []
    context.globalCompositeOperation = 'source-over'
    context.beginPath()
    for (let i = 0; i < RAYS; i++) {
      const angle = (2 * Math.PI * i) / RAYS
      const [dx, dy] = [2 * Math.cos(angle), 2 * Math.sin(angle)]
      let { x, y } = car
      let hit = false
      for (let r = 0; r < RANGE && !hit; r += 2) {
        x += dx
        y += dy
        if (x < 0 || y < 0 || x >= width || y >= height) break
        hit = solid[Math.floor(y) * width + Math.floor(x)] === 1
      }
      scan.push({ x, y, hit })
      if (!hit || known[cellAt(x, y)]) continue
      known[cellAt(x, y)] = 1
      found = true
      context.moveTo(x, y)
      context.arc(x, y, reveal, 0, 2 * Math.PI)
    }
    glow = 1
    if (!found) return false

    // Keep only the parts of the new spots that lie on the letters
    context.fill()
    context.globalCompositeOperation = 'destination-in'
    context.drawImage(letters, 0, 0, width, height)
    distance = distancesTo(known)
    paintShade()
    return true
  }

  // ---- The planner

  function createQueue() {
    const keys = []
    const values = []
    return {
      get size() { return keys.length },
      push(key, value) {
        let i = keys.length
        while (i > 0) {
          const parent = (i - 1) >> 1
          if (keys[parent] <= key) break
          keys[i] = keys[parent]
          values[i] = values[parent]
          i = parent
        }
        keys[i] = key
        values[i] = value
      },
      pop() {
        const top = values[0]
        const key = keys.pop()
        const value = values.pop()
        const n = keys.length
        if (n === 0) return top
        let i = 0
        while (2 * i + 1 < n) {
          let child = 2 * i + 1
          if (child + 1 < n && keys[child + 1] < keys[child]) child++
          if (keys[child] >= key) break
          keys[i] = keys[child]
          values[i] = values[child]
          i = child
        }
        keys[i] = key
        values[i] = value
        return top
      }
    }
  }

  /** Driving close to a wall costs up to twice as much. */
  const closeness = (cell) => 1 + Math.max(0, 26 - distance[cell]) / 26

  /** Cost from every cell to the goal for a point that can move in any direction. It guides the search below. */
  function costsTo(goal) {
    const costs = new Float32Array(columns * rows).fill(Infinity)
    const queue = createQueue()
    const start = cellAt(goal.x, goal.y)
    costs[start] = 0
    queue.push(0, start)
    while (queue.size) {
      const cell = queue.pop()
      const [x, y] = [cell % columns, Math.floor(cell / columns)]
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const [a, b] = [x + dx, y + dy]
          if ((!dx && !dy) || a < 0 || b < 0 || a >= columns || b >= rows) continue
          const next = b * columns + a
          if (distance[next] <= CLEARANCE) continue
          const cost = costs[cell] + CELL * Math.hypot(dx, dy) * closeness(next)
          if (cost >= costs[next]) continue
          costs[next] = cost
          queue.push(cost, next)
        }
      }
    }
    return costs
  }

  /** Hybrid A*: searches over position and heading, with arcs that the car can drive forward or in reverse. */
  function plan(from, goal) {
    const costs = costsTo(goal)
    const queue = createQueue()
    const visited = new Set()
    const keyOf = (x, y, angle) => {
      const turn = Math.round((angle / (2 * Math.PI)) * HEADINGS) % HEADINGS
      return cellAt(x, y) * HEADINGS + ((turn + HEADINGS) % HEADINGS)
    }
    queue.push(0, { ...from, cost: 0, parent: null })
    for (let n = 0; queue.size && n < 120000; n++) {
      const node = queue.pop()
      const key = keyOf(node.x, node.y, node.a)
      if (visited.has(key)) continue
      visited.add(key)
      if (Math.hypot(node.x - goal.x, node.y - goal.y) < 1.5 * CELL) {
        const route = []
        for (let k = node; k; k = k.parent) route.push({ x: k.x, y: k.y, a: k.a, steer: k.steer, gear: k.gear })
        return { points: route.reverse(), searched: visited.size }
      }
      for (const gear of [1, -1]) {
        for (const steer of [-1, 0, 1]) {
          const turn = (gear * STEP * steer) / turningRadius
          const x = node.x + gear * STEP * Math.cos(node.a + turn / 2)
          const y = node.y + gear * STEP * Math.sin(node.a + turn / 2)
          const a = node.a + turn
          if (!isFree(x, y) || !isFree(x + 9 * Math.cos(a), y + 9 * Math.sin(a))) continue
          const cell = cellAt(x, y)
          if (costs[cell] === Infinity || visited.has(keyOf(x, y, a))) continue
          const cost = node.cost + STEP * (gear < 0 ? 1.7 : 1) * closeness(cell) +
            (gear !== node.gear ? 26 : 0) + 5 * Math.abs(steer - node.steer) + 1.2 * Math.abs(steer)
          queue.push(cost + 1.25 * costs[cell], { x, y, a, steer, gear, cost, parent: node })
        }
      }
    }
    return null
  }

  // ---- Two other planners, for comparison. Both treat the car as a point that can turn on the spot

  /** A* on the cells of the map, with eight directions. */
  function planOnGrid(from, goal) {
    const start = cellAt(from.x, from.y)
    const end = cellAt(goal.x, goal.y)
    const centerOf = (cell) => ({ x: ((cell % columns) + 0.5) * CELL, y: (Math.floor(cell / columns) + 0.5) * CELL })
    const target = centerOf(end)
    const costs = new Float32Array(columns * rows).fill(Infinity)
    const parents = new Int32Array(columns * rows).fill(-1)
    const done = new Uint8Array(columns * rows)
    const queue = createQueue()
    let searched = 0
    costs[start] = 0
    queue.push(0, start)
    while (queue.size) {
      const cell = queue.pop()
      if (done[cell]) continue
      done[cell] = 1
      searched++
      if (cell === end) {
        const points = [{ x: goal.x, y: goal.y }]
        for (let k = parents[end]; k !== start && k >= 0; k = parents[k]) points.push(centerOf(k))
        points.push({ x: from.x, y: from.y })
        return { points: points.reverse(), searched }
      }
      const { x, y } = centerOf(cell)
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const [a, b] = [x + dx * CELL, y + dy * CELL]
          if (!isFree(a, b)) continue
          const next = cellAt(a, b)
          const cost = costs[cell] + CELL * Math.hypot(dx, dy)
          if (cost >= costs[next]) continue
          costs[next] = cost
          parents[next] = cell
          // The shortest way with eight directions and no walls
          const [h, v] = [Math.abs(a - target.x), Math.abs(b - target.y)]
          queue.push(cost + Math.max(h, v) + (Math.SQRT2 - 1) * Math.min(h, v), next)
        }
      }
    }
    return null
  }

  /** RRT: grows a tree toward random points until a branch reaches the goal. */
  function planAtRandom(from, goal) {
    const tree = [{ x: from.x, y: from.y, parent: null }]
    for (let searched = 1; searched <= 8000; searched++) {
      const aim = Math.random() < 0.08 ? goal : { x: Math.random() * width, y: Math.random() * height }
      const away = ({ x, y }) => Math.hypot(x - aim.x, y - aim.y)
      const near = tree.reduce((best, node) => (away(node) < away(best) ? node : best))
      const reach = Math.min(1, BRANCH / (away(near) || 1))
      const node = { x: near.x + reach * (aim.x - near.x), y: near.y + reach * (aim.y - near.y), parent: near }
      if (!isClear(near, node)) continue
      tree.push(node)
      if (Math.hypot(node.x - goal.x, node.y - goal.y) > BRANCH || !isClear(node, goal)) continue
      const points = [{ x: goal.x, y: goal.y }]
      for (let k = node; k; k = k.parent) points.push({ x: k.x, y: k.y })
      return { points: points.reverse(), searched, tree }
    }
    return null
  }

  function isClear(p, q) {
    const steps = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 3) || 1
    for (let i = 1; i <= steps; i++) if (!isFree(p.x + (i / steps) * (q.x - p.x), p.y + (i / steps) * (q.y - p.y))) return false
    return true
  }

  function compare(route) {
    const [from, goal] = [car, goals[0]]
    others = { grid: planOnGrid(from, goal), random: planAtRandom(from, goal) }
    const describe = (name, result, unit) => {
      const line = results.querySelector(`[data-planner=${name}]`)
      if (!result) {
        line.textContent = 'found no way'
        return
      }
      const { points, searched } = result
      const length = points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0)
      line.textContent = `${Math.round(length / CAR_LENGTH)} car lengths, ${searched.toLocaleString('en-US')} ${unit}`
    }
    describe('hybrid', route, 'poses searched')
    describe('grid', others.grid, 'cells searched')
    describe('random', others.random, 'random points tried')
    results.hidden = false
  }

  function setComparing(value) {
    comparing = value
    others = null
    results.hidden = true
    compareButton.textContent = value ? 'Stop comparing' : 'Compare planners'
  }

  // ---- Driving

  /** Plans to the next goal. Goals that can't be reached are dropped. */
  function planNext() {
    for (; goals.length; goals.shift()) {
      const route = plan(car, goals[0])
      if (route) {
        position = 0
        path = route.points
        return route
      }
      if (!mapping) status.textContent = 'It can’t find a way there within its turning circle. Try somewhere else.'
    }
    path = null
    return null
  }

  const isBlocked = () => path.slice(Math.floor(position) + 1).some(({ x, y }) => !isFree(x, y))

  function moveAlong(steps) {
    position = Math.min(path.length - 1, position + steps)
    const i = Math.floor(position)
    const [p, q] = [path[i], path[Math.min(path.length - 1, i + 1)]]
    const t = position - i
    car = { x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y), a: p.a + t * (q.a - p.a), steer: q.steer, gear: q.gear }
    trail.push({ x: car.x, y: car.y })
  }

  function lookAndReplan() {
    if (!look() || !isBlocked()) return
    if (!planNext()) stop()
  }

  function arrive() {
    goals.shift()
    if (planNext()) return
    if (!mapping) status.textContent = 'There. Click anywhere to send it on.'
    stop()
  }

  /** The car has nowhere left to go. The first time, that means the map is done. */
  function stop() {
    if (!mapping) return
    mapping = false
    heading.classList.add('seen')
    box.classList.add('ready')
    button.disabled = compareButton.disabled = false
    status.textContent = READY
  }

  function animate(time) {
    const dt = Math.min(0.05, Math.max(0, (time - lastTime) / 1000))
    lastTime = time
    if (path) {
      moveAlong(dt * (narrow ? 17 : 27))
      if (time - lastScan > SCAN_EVERY) {
        lastScan = time
        lookAndReplan()
      }
      if (path && position >= path.length - 1) arrive()
    } else {
      glow = glow > 0.02 ? glow * 0.02 ** dt : 0
    }
    draw()
    frame = path || glow ? requestAnimationFrame(animate) : 0
  }

  function drive() {
    if (still) {
      while (path) {
        for (let i = 0; i < 3; i++) moveAlong(1)
        lookAndReplan()
        if (path && position >= path.length - 1) arrive()
      }
      glow = 0
      draw()
    } else if (!frame) {
      lastTime = performance.now()
      frame = requestAnimationFrame(animate)
    }
  }

  function send(x, y) {
    if (!hasRoom(x, y, CLEARANCE + 3)) {
      status.textContent = 'Too close to the letters for the car to fit. Try a little further out.'
      return
    }
    goals = [{ x, y }]
    trail = [{ x: car.x, y: car.y }]
    status.textContent = 'On its way.'
    others = null
    results.hidden = true
    const route = planNext()
    if (!route) return draw()
    if (comparing) compare(route)
    drive()
  }

  function sendSomewhere() {
    for (let i = 0; i < 100; i++) {
      const x = Math.random() * width
      const y = Math.random() * height
      if (hasRoom(x, y, 18) && Math.hypot(x - car.x, y - car.y) > width / 4) return send(x, y)
    }
  }

  function start() {
    cancelAnimationFrame(frame)
    frame = 0
    mapping = true
    status.textContent = MAPPING
    heading.classList.remove('seen')
    box.classList.remove('ready')
    button.disabled = compareButton.disabled = true
    setComparing(false)
    buildWorld()
    car = { x: 0.04 * width + 14, y: height - 26, a: 0, steer: 0, gear: 1 }
    trail = [{ x: car.x, y: car.y }]
    goals = [{ x: 0.95 * width, y: 0.14 * height }, { x: 0.05 * width + 10, y: 0.14 * height }]
    look()
    if (!planNext()) stop()
    drive()
  }

  // ---- Drawing

  function paintShade() {
    const context = shade.getContext('2d')
    context.clearRect(0, 0, width, height)
    context.fillStyle = PEN
    distance.forEach((d, i) => {
      if (d > 42) return
      context.globalAlpha = 0.17 * (1 - d / 46) ** 1.3
      context.fillRect((i % columns) * CELL, Math.floor(i / columns) * CELL, CELL - 1, CELL - 1)
    })
  }

  function drawLine(points) {
    c.beginPath()
    for (const { x, y } of points) c.lineTo(x, y)
    c.stroke()
  }

  function drawOthers() {
    const { grid, random } = others
    c.strokeStyle = OTHER
    if (random) {
      c.lineWidth = 0.75
      c.globalAlpha = 0.35
      c.beginPath()
      for (const { x, y, parent } of random.tree) {
        if (!parent) continue
        c.moveTo(parent.x, parent.y)
        c.lineTo(x, y)
      }
      c.stroke()
      c.globalAlpha = 1
      c.lineWidth = 1.5
      c.setLineDash([5, 4])
      drawLine(random.points)
      c.setLineDash([])
    }
    c.lineWidth = 1.5
    if (grid) drawLine(grid.points)
  }

  function drawLidar() {
    c.globalAlpha = 0.1 * glow
    c.lineWidth = 1
    for (let i = 0; i < scan.length; i += 5) drawLine([car, scan[i]])
    c.globalAlpha = glow
    for (const { x, y, hit } of scan) if (hit) c.fillRect(x - 1.25, y - 1.25, 2.5, 2.5)
    c.globalAlpha = 1
  }

  function drawCar() {
    c.save()
    c.translate(car.x, car.y)
    c.rotate(car.a)
    c.fillStyle = INK
    for (const side of [-8, 8]) {
      for (const [along, turn] of [[-8, 0], [8, car.steer / 2]]) {
        c.save()
        c.translate(along, side)
        c.rotate(turn)
        c.fillRect(-4, -2, 8, 4)
        c.restore()
      }
    }
    c.fillStyle = PEN
    c.beginPath()
    c.roundRect(-14, -7, 28, 14, 4)
    c.fill()
    c.fillStyle = '#fff'
    c.beginPath()
    c.arc(0, 0, 3.2, 0, 2 * Math.PI)
    c.fill()
    c.restore()
  }

  function draw() {
    c.clearRect(0, 0, width, height)
    c.drawImage(shade, 0, 0, width, height)
    c.drawImage(ink, 0, 0, width, height)
    c.lineJoin = c.lineCap = 'round'
    if (others) drawOthers()
    c.strokeStyle = c.fillStyle = PEN
    if (glow) drawLidar()
    c.lineWidth = 2
    drawLine(trail)
    if (path) {
      c.setLineDash([1, 6])
      drawLine([car, ...path.slice(Math.floor(position) + 1)])
      c.setLineDash([])
      c.beginPath()
      c.arc(goals[0].x, goals[0].y, 8, 0, 2 * Math.PI)
      c.stroke()
    }
    drawCar()
  }

  // ---- Start

  box.addEventListener('click', (event) => {
    if (mapping) return
    const { left, top } = box.getBoundingClientRect()
    send(event.clientX - left, event.clientY - top)
  })
  button.addEventListener('click', sendSomewhere)
  compareButton.addEventListener('click', () => {
    setComparing(!comparing)
    status.textContent = comparing ? 'Click anywhere to plan the same trip in three ways.' : READY
    if (!frame) draw()
  })

  // Phones change the window height while scrolling, so only a new width builds a new map
  let builtFor = innerWidth
  addEventListener('resize', () => {
    if (innerWidth === builtFor) return
    builtFor = innerWidth
    start()
  })

  // The letters are walls, so their font has to be there first. Without it, the fallback font does.
  const timeout = new Promise((resolve) => setTimeout(resolve, 2500))
  Promise.race([document.fonts.load('600 100px "STIX Two Text"'), timeout]).catch(() => {}).then(start)
})()
