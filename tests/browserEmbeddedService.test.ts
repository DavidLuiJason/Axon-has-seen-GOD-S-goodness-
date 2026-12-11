import test from 'node:test';
import assert from 'node:assert/strict';
import { EmbeddedWebUiService, type EmbeddedPlugin, type EmbeddedReply, type EmbeddedStorage } from '../src/web/ui/embeddedWebService.ts';
import { getWebUiService, setWebUiServiceFactory } from '../src/web/ui/webUiService.ts';

class FakeEmbedded implements EmbeddedPlugin {
  calls: { command: string; args: Record<string, unknown> }[] = [];
  pages = 0;
  replies: Record<string, EmbeddedReply> = {};
  listeners = new Map<string, ((data: Record<string, unknown>) => void)[]>();
  async embed(options: { command: string; args?: Record<string, unknown> }): Promise<EmbeddedReply> {
    this.calls.push({ command: options.command, args: options.args ?? {} });
    if (this.replies[options.command]) return this.replies[options.command] as EmbeddedReply;
    if (options.command === 'newTab') { this.pages += 1; return { ok: true, index: this.pages - 1 }; }
    if (options.command === 'closeTab') { this.pages -= 1; return { ok: true }; }
    return { ok: true };
  }
  async addListener(name: string, listener: (data: Record<string, unknown>) => void) { this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]); return { remove: async () => undefined }; }
  emit(name: string, data: Record<string, unknown>) { for (const l of this.listeners.get(name) ?? []) l(data); }
  commands() { return this.calls.map((c) => c.command); }
  last(command: string) { return [...this.calls].reverse().find((c) => c.command === command); }
}
class MemoryStorage implements EmbeddedStorage {
  data = new Map<string, string>();
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) { this.data.set(key, value); }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const row = (index: number, url: string, extra: Record<string, unknown> = {}) => ({ index, url, title: 'T ' + url, loading: false, progress: 100, canGoBack: false, canGoForward: false, desktop: false, ...extra });
async function make(storage: EmbeddedStorage | null = null) {
  const native = new FakeEmbedded();
  const web = new EmbeddedWebUiService(native, storage, { thumbnailDelayMs: 5, guard: false });
  await wait(0);
  return { native, web };
}

test('a normal tab opens its page natively on the first search and navigates the same page afterwards', async () => {
  const { native, web } = await make();
  await web.newTab('normal');
  assert.equal(native.commands().includes('newTab'), false, 'a blank tab has no native page');
  assert.equal((await web.search('shop.example.com/item')).ok, true);
  assert.deepEqual(native.last('newTab')?.args, { url: 'https://shop.example.com/item' });
  assert.equal(web.getState().tabs[0]?.title, 'shop.example.com');
  assert.equal(web.getState().tabs[0]?.loading, true);
  await web.search('best phone deals');
  assert.equal(native.last('navigate')?.args.url, 'https://www.google.com/search?q=best%20phone%20deals');
  assert.equal(native.pages, 1);
});

test('native state updates the tab and a page opened by a website becomes a new screen tab', async () => {
  const { native, web } = await make();
  await web.newTab('normal'); await web.search('a.example.com');
  native.emit('embedState', { tabs: [row(0, 'https://a.example.com/', { title: 'Alpha', canGoBack: true })], active: 0 });
  const first = web.getState().tabs[0];
  assert.deepEqual([first?.title, first?.canGoBack, first?.loading, first?.secure], ['Alpha', true, false, true]);
  native.emit('embedState', { tabs: [row(0, 'https://a.example.com/'), row(1, 'https://pop.example.com/', { title: 'Popup' })], active: 1 });
  assert.equal(web.getState().tabs.length, 2);
  assert.equal(web.getState().tabs[1]?.title, 'Popup');
  assert.equal(web.getState().activeTabId, web.getState().tabs[1]?.id);
});

test('history gets one entry per page, never about:blank, and a picture is taken for the open tab', async () => {
  const { native, web } = await make();
  await web.newTab('normal'); await web.search('a.example.com');
  native.replies.thumbnail = { ok: true, dataUrl: 'data:image/jpeg;base64,AAAA' };
  native.emit('embedState', { tabs: [row(0, 'https://a.example.com/')], active: 0 });
  native.emit('embedPageFinished', row(0, 'https://a.example.com/'));
  native.emit('embedPageFinished', row(0, 'https://a.example.com/'));
  native.emit('embedPageFinished', row(0, 'about:blank'));
  assert.deepEqual((await web.listHistory()).map((h) => h.url), ['https://a.example.com/']);
  await wait(30);
  assert.equal(web.getState().tabs[0]?.thumbnail, 'data:image/jpeg;base64,AAAA');
});

test('switching tabs shows the right native page, creates a restored tab\'s page lazily, and hides it for blank and private tabs', async () => {
  const storage = new MemoryStorage();
  const first = await make(storage);
  await first.web.newTab('normal'); await first.web.search('a.example.com');
  await first.web.newTab('normal'); await first.web.search('b.example.com');
  await wait(450);
  const second = await make(storage);
  assert.equal(second.web.getState().tabs.length, 2);
  assert.equal(second.native.pages, 0, 'nothing is loaded until a tab is shown');
  const [a, b] = second.web.getState().tabs;
  await second.web.switchTab(a?.id ?? '');
  await wait(0);
  assert.deepEqual(second.native.last('newTab')?.args, { url: 'https://a.example.com' });
  await second.web.switchTab(b?.id ?? ''); await wait(0);
  await second.web.switchTab(a?.id ?? ''); await wait(0);
  assert.deepEqual(second.native.last('switchTab')?.args, { index: 0 });
  await second.web.newTab('incognito'); await wait(0);
  assert.equal(second.native.last('hide') !== undefined, true);
  const refused = await second.web.search('example.com');
  assert.equal(refused.ok === false && refused.reason, 'coming-soon');
});

test('closing a tab closes its native page and keeps the others in step', async () => {
  const { native, web } = await make();
  await web.newTab('normal'); await web.search('a.example.com');
  await web.newTab('normal'); await web.search('b.example.com');
  const [a, b] = web.getState().tabs;
  await web.closeTab(a?.id ?? '');
  assert.deepEqual(native.last('closeTab')?.args, { index: 0 });
  native.emit('embedState', { tabs: [row(0, 'https://b.example.com/', { title: 'Bee' })], active: 0 });
  assert.equal(web.getState().tabs.find((t) => t.id === b?.id)?.title, 'Bee');
  assert.deepEqual(web.recentlyClosed().map((t) => t.url), ['https://a.example.com']);
});

test('navigation and page tools become the right native commands and failures are reported', async () => {
  const { native, web } = await make();
  await web.newTab('normal'); await web.search('a.example.com');
  await web.goBack(); await web.goForward(); await web.reload(); await web.stop();
  assert.deepEqual(native.commands().slice(-4), ['back', 'forward', 'reload', 'stop']);
  native.replies.find = { ok: true, matches: 4 };
  const found = await web.findInPage('word', true);
  assert.deepEqual(found.ok && found.value, { matches: 4 });
  const desktop = await web.toggleDesktopSite();
  assert.deepEqual(desktop.ok && desktop.value, { enabled: true });
  assert.equal(native.last('desktop')?.args.enabled, true);
  assert.equal((await web.toggleReaderMode()).ok, true);
  assert.deepEqual(native.last('tool')?.args, { name: 'readerMode' });
  await web.toggleReaderMode();
  assert.equal(native.last('reload') !== undefined, true);
  await web.search('anything');
  native.replies.navigate = { ok: false, message: 'There is no open page.' };
  const failed = await web.search('x.example.com');
  assert.ok(!failed.ok && failed.reason === 'failed' && /no open page/.test(failed.message));
});

test('translate, share, download and clear data use the browser commands', async () => {
  const { native, web } = await make();
  await web.newTab('normal'); await web.search('news.example.com');
  await web.translatePage('fr');
  assert.match(String(native.last('navigate')?.args.url), /^https:\/\/translate\.google\.com\/translate\?sl=auto&tl=fr&u=/);
  assert.equal((await web.translatePage('xx; drop')).ok, false);
  await web.share('pdf'); assert.equal(native.last('pdf') !== undefined, true);
  await web.share('link'); assert.equal(native.last('copyText')?.args.text, 'https://translate.google.com/translate?sl=auto&tl=fr&u=' + encodeURIComponent('https://news.example.com'));
  native.replies.tool = { ok: true, text: 'all the words' };
  await web.share('copyText'); assert.equal(native.last('copyText')?.args.text, 'all the words');
  await web.share('shareText'); assert.equal(native.last('shareText')?.args.text, 'all the words');
  native.replies.tool = { ok: true, text: '' };
  assert.equal((await web.share('copyText')).ok, false);
  await web.downloadPage(); assert.equal(native.last('downloadPage') !== undefined, true);
  native.emit('embedDownload', { title: 'file.pdf', url: 'https://x.test/file.pdf' });
  assert.equal((await web.listDownloads())[0]?.title, 'file.pdf');
  native.emit('embedPageFinished', row(0, 'https://news.example.com/'));
  assert.equal((await web.listHistory()).length, 1);
  await web.clearBrowsingData(['history', 'cookies']);
  assert.deepEqual(native.last('clearData')?.args, { what: ['cookies'] });
  assert.equal((await web.listHistory()).length, 0);
});

test('the page area is reported to the native layer and hidden when there is none', async () => {
  const { native, web } = await make();
  await web.newTab('normal'); await web.search('a.example.com');
  web.setViewportRect({ x: 0, y: 64, width: 390, height: 600 }); await wait(0);
  assert.deepEqual(native.last('rect')?.args, { x: 0, y: 64, width: 390, height: 600 });
  web.setViewportRect(null); await wait(0);
  assert.equal(native.commands().at(-1), 'hide');
});

test('only normal tabs are saved, thumbnails are not, and bad saved data is ignored', async () => {
  const storage = new MemoryStorage();
  const { native, web } = await make(storage);
  await web.newTab('normal'); await web.search('a.example.com');
  await web.newTab('stealth');
  native.replies.thumbnail = { ok: true, dataUrl: 'data:image/jpeg;base64,BBBB' };
  native.emit('embedState', { tabs: [row(0, 'https://a.example.com/')], active: 0 });
  await wait(450);
  const saved = JSON.parse(storage.getItem('axon.web.state.v1') ?? '{}') as { tabs: { kind: string; thumbnail?: string }[] };
  assert.deepEqual(saved.tabs.map((t) => t.kind), ['normal']);
  assert.equal(saved.tabs[0]?.thumbnail, undefined);
  const broken = new MemoryStorage(); broken.setItem('axon.web.state.v1', '{not json');
  const again = await make(broken);
  assert.equal(again.web.getState().tabs.length, 0);
});

test('a native error never breaks the screen service and the factory door can return it', async () => {
  const native = new FakeEmbedded();
  native.embed = async () => { throw new Error('plugin gone'); };
  const web = new EmbeddedWebUiService(native, null, { guard: false });
  await web.newTab('normal');
  const result = await web.search('a.example.com');
  assert.ok(!result.ok && /plugin gone/.test(result.message));
  setWebUiServiceFactory(() => web);
  assert.equal(getWebUiService(), web);
  setWebUiServiceFactory(null);
  assert.notEqual(getWebUiService(), web);
});
