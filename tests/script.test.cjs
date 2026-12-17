const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const source = fs.readFileSync('script.js', 'utf8');
const post = (author, id, button = 'caret', extra = '') => `<article data-testid="tweet"><a role="link" href="https://x.com/${author}/status/${id}"><time>today</time></a>${extra}<button data-testid="${button}"></button></article>`;
function setup(html) {
    const dom = new JSDOM(`<main>${html}</main>`, { url: 'https://x.com/me/with_replies', runScripts: 'outside-only', pretendToBeVisual: true });
    const w = dom.window;
    w.confirm = () => true;
    w.HTMLElement.prototype.getClientRects = () => [1];
    w.HTMLElement.prototype.scrollIntoView = () => {};
    w.scrollBy = () => {};
    let clock = 0;
    w.Date.now = () => clock;
    w.setTimeout = fn => { clock += 200; return setTimeout(fn, 0); };
    w.console.error = () => {};
    w.eval(source);
    return { w, d: w.document, run: async mode => {
        w.document.querySelector('#tx-mode').value = mode;
        await w.document.querySelector('#tx-start').onclick();
    } };
}
function menu(d, text, onClick) {
    const m = d.createElement('div'); m.setAttribute('role', 'menu');
    m.innerHTML = `<button role="menuitem">${text}</button>`;
    m.firstChild.onclick = () => { m.remove(); onClick(); };
    d.body.append(m);
}
test('repost-only uses localized menu fallback, never opens own post menu', async () => {
    const { w, d, run } = setup(post('me', '1') + post('other', '2', 'unretweet'));
    let opened = 0;
    d.querySelector('[data-testid="caret"]').onclick = () => opened++;
    const undo = d.querySelector('[data-testid="unretweet"]');
    undo.onclick = () => menu(d, '리포스트 취소', () => undo.dataset.testid = 'retweet');
    await run('reposts');
    assert.equal(opened, 0);
    assert.match(d.querySelector('#tx-info').textContent, /^1개/);
    w.close();
});
test('posts-only ignores other authors and quoted repost buttons', async () => {
    const { w, d, run } = setup(post('other', '1') + post('me', '2', 'caret', '<div role="link"><button data-testid="unretweet"></button></div>'));
    let badClicks = 0;
    d.querySelectorAll('button[data-testid]').forEach(b => b.onclick = () => badClicks++);
    const own = d.querySelectorAll('article')[1];
    own.querySelector('[data-testid="caret"]').onclick = () => menu(d, '삭제', () => {
        const confirm = d.createElement('button'); confirm.dataset.testid = 'confirmationSheetConfirm';
        confirm.onclick = () => { own.remove(); confirm.remove(); };
        d.body.append(confirm);
    });
    await run('posts');
    assert.equal(badClicks, 0);
    assert.match(d.querySelector('#tx-info').textContent, /^1개/);
    w.close();
});
test('re-rendered post is not counted as deleted', async () => {
    const { w, d, run } = setup(post('me', '1'));
    const own = d.querySelector('article');
    own.querySelector('button').onclick = () => menu(d, 'Delete post', () => {
        const confirm = d.createElement('button'); confirm.dataset.testid = 'confirmationSheetConfirm';
        confirm.onclick = () => { own.replaceWith(own.cloneNode(true)); confirm.remove(); };
        d.body.append(confirm);
    });
    await run('posts');
    assert.match(d.querySelector('#tx-info').textContent, /^0개.*삭제 후 게시물이/);
    w.close();
});
test('stop while menu opens prevents confirmation', async () => {
    const { w, d, run } = setup(post('other', '1', 'unretweet'));
    let confirmed = false;
    let opened = false;
    d.querySelector('article button').onclick = () => {
        opened = true;
        menu(d, 'Undo repost', () => confirmed = true);
        d.querySelector('#tx-stop').click();
    };
    await run('reposts');
    assert.equal(opened, true);
    assert.equal(confirmed, false);
    assert.equal(d.querySelector('#tx-start').disabled, false);
    w.close();
});

// New X UI observed in Firefox: no tweet test IDs, no <time>, named buttons.
const newPost = (author, id, extra = '', pressed = 'false') => `<article role="none"><a href="/${author}">@${author}</a><a href="/${author}/status/${id}">17m</a><button aria-label="More" aria-haspopup="menu"></button>${extra}<a aria-hidden="true" href="/${author}/status/${id}" tabindex="-1"></a><button aria-label="0 reposts. Repost" aria-pressed="${pressed}" aria-haspopup="menu"></button></article>`;
function newConfirmation(d, heading, onDelete) {
    const dialog = d.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.innerHTML = `<h2>${heading}</h2><button>Cancel</button><button>Delete</button>`;
    dialog.lastChild.onclick = () => { onDelete(); dialog.remove(); };
    d.body.append(dialog);
}
test('new X UI deletes own posts using article, permalink, named menu and dialog', async () => {
    const { w, d, run } = setup(newPost('me', '10', '<div role="link"><a href="/quoted/status/99">Dec 15</a><button aria-label="More"></button></div>') + newPost('other', '11'));
    const own = d.querySelector('article');
    let deleted = 0;
    let wrongClicks = 0;
    d.querySelectorAll('article button').forEach(b => b.onclick = () => wrongClicks++);
    own.querySelector('button').onclick = () => menu(d, 'Delete', () => {
        newConfirmation(d, 'Delete post?', () => { deleted++; own.remove(); });
    });
    await run('posts');
    assert.equal(deleted, 1);
    assert.equal(wrongClicks, 0);
    assert.match(d.querySelector('#tx-info').textContent, /^1개/);
    w.close();
});
test('new X UI undoes pressed reposts without toggling ordinary repost buttons', async () => {
    const { w, d, run } = setup(newPost('other', '20', '', 'true') + newPost('other', '21'));
    const repost = d.querySelector('button[aria-pressed="true"]');
    let undone = 0;
    let wrongClicks = 0;
    d.querySelectorAll('article button').forEach(b => b.onclick = () => wrongClicks++);
    repost.onclick = () => menu(d, 'Undo repost', () => {
        undone++; repost.setAttribute('aria-pressed', 'false');
    });
    await run('reposts');
    assert.equal(undone, 1);
    assert.equal(wrongClicks, 0);
    assert.match(d.querySelector('#tx-info').textContent, /^1개/);
    w.close();
});
test('unrelated dialog Delete button is never confirmed', async () => {
    const { w, d, run } = setup(newPost('me', '30'));
    let deleted = false;
    d.querySelector('article button').onclick = () => menu(d, 'Delete', () => {
        newConfirmation(d, 'Delete account?', () => deleted = true);
    });
    await run('posts');
    assert.equal(deleted, false);
    assert.match(d.querySelector('#tx-info').textContent, /삭제 확인 창을 찾지 못했습니다/);
    w.close();
});
