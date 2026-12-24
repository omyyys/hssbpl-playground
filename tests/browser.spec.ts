import { expect, test, type Page } from '@playwright/test'
import { readFileSync, readdirSync } from 'node:fs'

const read = (file: string) => readFileSync(file, 'utf8')
const stdio = 'include "stdio.sbpl"\n'

test.beforeEach(async ({ page }) => {
  page.on('pageerror', error => { throw error })
  page.on('console', message => {
    expect.soft(message.type(), message.text()).not.toBe('error')
  })
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeVisible()
})

async function edit(page: Page, text: string) {
  const editor = page.locator('.cm-content')
  await editor.focus()
  await editor.press('Control+a')
  if (!text) return editor.press('Backspace')
  await editor.evaluate((element, text) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', text)
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }))
  }, text)
}

async function result(page: Page, code = 0) {
  await expect(page.locator('#run')).toBeEnabled({ timeout: 10000 })
  const stderr = await page.locator('#stderr').textContent()
  expect(await page.locator('#detail').textContent(), stderr ?? '').toContain('Exit code ' + code)
  return { stdout: await page.locator('#stdout').textContent(), stderr }
}

async function execute(page: Page, source: string, code = 0) {
  await edit(page, source)
  await page.click('#run')
  return result(page, code)
}

test('Tab inserts four spaces at the cursor and indents selected lines', async ({ page }) => {
  const editor = page.locator('.cm-content')
  await edit(page, '1print')
  await editor.press('Home')
  await editor.press('ArrowRight')
  await editor.press('Tab')
  await expect(editor).toBeFocused()
  expect(await editor.textContent()).toBe('1    print')
  await expect(page.locator('#position')).toHaveText('Ln 1, Col 6')
  await editor.press('Control+z')
  expect(await editor.textContent()).toBe('1print')

  await edit(page, '1 print\n2 print')
  await editor.press('Control+a')
  await editor.press('Tab')
  expect(await editor.locator('.cm-line').allTextContents()).toEqual(['    1 print', '    2 print'])
  await editor.press('Shift+Tab')
  expect(await editor.locator('.cm-line').allTextContents()).toEqual(['1 print', '2 print'])
})

test('example name tracks selection, saved drafts and edits', async ({ page }) => {
  const active = page.locator('#examples option:checked')
  await expect(active).toHaveText('Square')
  await page.selectOption('#examples', { label: 'Heap memory' })
  await expect(active).toHaveText('Heap memory')
  await page.reload()
  await expect(active).toHaveText('Heap memory')
  await edit(page, '1234 print')
  await expect(active).toHaveText('Custom')
  await page.reload()
  await expect(active).toHaveText('Custom')
})

test('default, shortcuts, examples, isolated input and local assets', async ({ page, baseURL }) => {
  const requests: string[] = []
  page.context().on('request', req => {
    expect.soft(req.method()).toBe('GET')
    expect.soft(req.postData()).toBeNull()
    requests.push(req.url())
  })
  await page.reload()
  await page.click('#run')
  expect(await result(page)).toEqual({ stdout: '25\n', stderr: '' })
  for (const shortcut of ['Control+Enter', 'Meta+Enter']) {
    await page.keyboard.press(shortcut)
    expect((await result(page)).stdout).toBe('25\n')
  }
  for (const [label, expected] of [
    ['Recursion', '3628800\n'], ['Loops', '3\n2\n1\n0\n6\n0\n'],
    ['Structs', 'Area = 42\nBytes = 16\n'], ['Heap memory', '0\n91\n1\n'],
  ]) {
    await page.selectOption('#examples', { label })
    await page.fill('#stdin', 'secret input é')
    await page.click('#run')
    expect((await result(page)).stdout).toBe(expected)
  }
  const echo = stdio + `declare buffer char 1024
STDIN buffer 1024 fread let count
STDOUT buffer count sys_write drop`
  await page.fill('#stdin', 'secret input é')
  expect((await execute(page, echo)).stdout).toBe('secret input é')
  await page.fill('#stdin', 'Z')
  expect((await execute(page, stdio + 'getchar putchar')).stdout).toBe('Z')
  await page.fill('#stdin', '')
  expect((await execute(page, stdio + 'var c char\n0 c 1 sys_read print')).stdout).toBe('0\n')
  expect((await execute(page, stdio + `"abc" 0 'Z' char$$ "abc" puts`)).stdout).toBe('Zbc\n')
  expect((await execute(page, stdio + '"abc" puts')).stdout).toBe('abc\n')
  expect((await execute(page, 'include "https://example.invalid/private.sbpl"', 1)).stderr).toContain('include file not found')
  expect(requests.every(url => url.startsWith(baseURL!) &&
    /^(index\.html|assets\/[\w-]+\.(js|css)|sbplsbpl\/sbpl\.wasm|sbplsbpl\/std\/\w+\.sbpl)?$/.test(url.slice(baseURL!.length)))).toBe(true)
  expect(requests.filter(url => url.endsWith('.wasm'))).toEqual([baseURL + 'sbplsbpl/sbpl.wasm'])
  expect(requests.filter(url => url.endsWith('.sbpl')).sort()).toEqual(
    readdirSync('public/sbplsbpl/std').sort().map(name => baseURL + 'sbplsbpl/std/' + name))
})

for (const group of ['shared', 'native', 'interpreter', 'errors/typecheck', 'errors/runtime']) {
  test('pinned fixtures — ' + group, async ({ page }) => {
    test.setTimeout(90000)
    const dir = 'hssbpl/tests/' + group
    const errors = group.startsWith('errors/')
    const fixtures = readdirSync(dir).filter(file => file.endsWith('.sbpl'))
    expect(fixtures.length).toBeGreaterThan(0)
    for (const file of fixtures) {
      await test.step(file, async () => {
        const path = dir + '/' + file
        const actual = await execute(page, read(path), errors ? 1 : 0)
        const expected = read(path.replace('.sbpl', errors ? '.err' : '.txt'))
        if (errors) expect(actual.stderr?.split('\n')[0]).toBe('main.sbpl:' + expected.trimEnd())
        else expect(actual).toEqual({ stdout: expected, stderr: '' })
      })
    }
  })
}

test('diagnostics, partial writes, UTF-8, inert markup and exit status', async ({ page }) => {
  expect((await execute(page, 'if 1 then', 1)).stderr).toContain('error:')
  const fault = await execute(page, '42 print 1 0 /', 1)
  expect(fault.stdout).toBe('42\n')
  expect(fault.stderr).toContain('division by zero')
  const html = '<img src=x onerror=alert(1)>'
  const program = stdio + `195 char putchar 169 char putchar "${html}" prints "err" eprints 7 exit`
  expect(await execute(page, program, 7)).toEqual({ stdout: 'é' + html, stderr: 'err' })
  await expect(page.locator('#console img')).toHaveCount(0)
  expect((await execute(page, stdio + 'time 0 > print sys_fork print "file" fopenr print 35 0 0 __syscall2__ print')).stdout)
    .toBe('1\n-38\n-38\n-38\n')
})

test('Stop terminates a running worker and allows a fresh run', async ({ page }) => {
  await edit(page, '123 print while 1 do end')
  await page.click('#run')
  await expect(page.locator('#stdout')).toHaveText('123')
  await page.click('#stop')
  await expect(page.locator('#status')).toHaveText('Stopped')
  expect((await execute(page, '9 print')).stdout).toBe('9\n')
})

test('execution timer ticks while running, freezes on Stop and resets on Clear', async ({ page }) => {
  const timer = page.getByRole('timer', { name: 'Execution time' })
  await expect(timer).toHaveText('—')
  await page.getByRole('button', { name: /hssbpl/ }).click()
  await edit(page, 'while 1 do end')
  await page.clock.install()
  await page.click('#run')
  await expect(page.locator('#status')).toHaveText('Running')
  const initial = await timer.textContent()
  await page.clock.fastForward(150)
  await expect(timer).not.toHaveText(initial!)
  await page.click('#stop')
  await expect(page.locator('#status')).toHaveText('Stopped')
  const stopped = await timer.innerText()
  expect(stopped).toMatch(/^\d+\.\d+ (ms|s)$/)
  await page.clock.fastForward(200)
  await expect(timer).toHaveText(stopped)
  await page.click('#clear')
  await expect(timer).toHaveText('—')
})

test('execution and startup deadlines', async ({ page }) => {
  // Shorten only the page timers, leaving worker execution unchanged.
  await page.addInitScript(() => {
    const schedule = window.setTimeout
    window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) =>
      schedule(fn, ms === 5000 ? 100 : ms === 30000 ? 2000 : ms, ...args)) as typeof window.setTimeout
  })
  await page.reload()
  await page.route('**/sbpl.wasm', () => {})
  await page.click('#run')
  await expect(page.locator('.runtime-choice').first()).toBeDisabled()
  await expect(page.locator('#detail')).toContainText('Startup timed out')
  await expect(page.getByRole('timer')).toHaveText('—')
  await expect(page.locator('.runtime-choice').first()).toBeEnabled()
  await page.unroute('**/sbpl.wasm')
  await edit(page, 'while 1 do end')
  await page.click('#run')
  await expect(page.locator('#detail')).toContainText('Execution timed out')
  await expect(page.getByRole('timer')).toHaveText(/\d+\.\d+ ms/)
  expect((await execute(page, '1 print')).stdout).toBe('1\n')
})

test('combined output cap and UTF-8 input limits', async ({ page }) => {
  await edit(page, stdio + 'declare buf char 65536\n"abc" eprints while 1 do 1 buf 65536 sys_write drop end')
  await page.click('#run')
  await expect(page.locator('#detail')).toContainText('1 MiB', { timeout: 8000 })
  expect(await page.locator('#stderr').textContent()).toBe('abc')
  expect((await page.locator('#stdout').textContent())?.length).toBe(1024 * 1024 - 3)
  const large = 'é'.repeat(131073)
  await edit(page, ';' + large)
  await page.click('#run')
  await expect(page.locator('#detail')).toContainText('Source exceeds 256 KiB')
  await edit(page, '3 print')
  await page.fill('#stdin', large)
  await page.click('#run')
  await expect(page.locator('#detail')).toContainText('Stdin exceeds 256 KiB')
  await page.fill('#stdin', '')
  await page.click('#run')
  expect((await result(page)).stdout).toBe('3\n')
})

test('missing library and recovery', async ({ page }) => {
  await page.route('**/std/math.sbpl', route => route.fulfill({ status: 404 }))
  await page.click('#run')
  await expect(page.locator('#detail')).toContainText('math.sbpl (HTTP 404)')
  await page.unroute('**/std/math.sbpl')
  await page.click('#run')
  expect((await result(page)).stdout).toBe('25\n')
})

test('layout and draft restoration without execution', async ({ page }) => {
  const bounds = async (selector: string) => (await page.locator(selector).boundingBox())!
  expect((await bounds('.output')).x).toBeGreaterThan((await bounds('.source')).width)
  expect((await bounds('.cm-activeLineGutter')).y).toBe((await bounds('.cm-activeLine')).y)
  await edit(page, '1234 print')
  await page.setViewportSize({ width: 375, height: 812 })
  await page.reload()
  await expect(page.locator('.cm-content')).toHaveText('1234 print')
  await expect(page.locator('#status')).toHaveText('Ready')
  expect(page.workers()).toHaveLength(0)
  const source = await bounds('.source')
  expect((await bounds('.output')).y).toBeGreaterThan(source.y + source.height)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
  await page.click('#run')
  expect((await result(page)).stdout).toBe('1234\n')
})

test('switching interpreters keeps the draft and input and loads matching runtimes', async ({ page, baseURL }) => {
  const sbplsbpl = page.getByRole('button', { name: /sbplsbpl/ })
  const hssbpl = page.getByRole('button', { name: /hssbpl/ })
  const requests: string[] = []
  page.on('request', req => {
    if (req.url().endsWith('.wasm') || req.url().endsWith('/stdio.sbpl')) requests.push(req.url())
  })
  await expect(sbplsbpl).toHaveAttribute('aria-pressed', 'true')
  await edit(page, stdio + 'getchar putchar')
  await page.fill('#stdin', 'Z')
  for (const name of ['sbplsbpl', 'hssbpl', 'sbplsbpl']) {
    await (name === 'sbplsbpl' ? sbplsbpl : hssbpl).click()
    await expect(name === 'sbplsbpl' ? sbplsbpl : hssbpl).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('header a')).toHaveAttribute('href', 'https://github.com/omyyys/sbplsbpl')
    await expect(page.locator('#stdout')).toBeEmpty()
    await expect(page.getByRole('timer')).toHaveText('—')
    await page.click('#run')
    expect(await result(page)).toEqual({ stdout: 'Z', stderr: '' })
    await expect(page.getByRole('timer')).toHaveText(/^\d+\.\d+ (ms|s)$/)
  }
  expect(requests.sort()).toEqual(['hssbpl', 'sbplsbpl'].flatMap(name => [
    baseURL + name + '/sbpl.wasm', baseURL + name + '/std/stdio.sbpl',
  ]))

  // Only the pinned sbplsbpl library defines SYS_GETPID.
  expect((await execute(page, 'include "linux.sbpl"\nSYS_GETPID print')).stdout).toBe('39\n')
  await hssbpl.click()
  await page.click('#run')
  expect((await result(page, 1)).stderr).toContain('undefined symbol or function: SYS_GETPID')
})
