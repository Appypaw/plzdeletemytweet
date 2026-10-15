// ==UserScript==
// @name         TweetXer (Posts, Replies & Reposts)
// @namespace    https://github.com/lucahammer/tweetXer/
// @version      2.4
// @description  프로필 게시물·답글 삭제 및 리포스트 취소
// @match        https://x.com/*
// @match        https://twitter.com/*
// @grant        GM_info
// @sandbox      DOM
// @inject-into  content
// @run-at       document-idle
// ==/UserScript==

(() => {
    'use strict';
    if (window.top !== window.self || document.getElementById('tweetxer-panel')) return;

    const panel = document.createElement('div');
    panel.id = 'tweetxer-panel';
    panel.style.cssText = 'position:fixed;top:20px;left:20px;z-index:2147483647;width:280px;padding:16px;background:#15202b;color:white;border:1px solid #536471;border-radius:12px;font:14px sans-serif;box-shadow:0 4px 16px #0006';
    panel.innerHTML = '<b>TweetXer</b><p id="tx-info" aria-live="polite">본인 프로필의 게시물 또는 답글 탭에서 시작하세요. 본인 글·답글을 삭제하고 리포스트를 취소합니다.</p><button id="tx-start" type="button">삭제 시작</button> <button id="tx-stop" type="button" disabled>중지</button>';
    document.body.appendChild(panel);
    const info = panel.querySelector('#tx-info');
    const start = panel.querySelector('#tx-start');
    const stop = panel.querySelector('#tx-stop');
    let running = false;
    let busy = false;
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const visible = el => el && el.getClientRects().length > 0;
    const findVisible = selector => Array.from(document.querySelectorAll(selector)).find(visible);

    async function waitFor(find, timeout = 6000) {
        const deadline = Date.now() + timeout;
        while (running && Date.now() < deadline) {
            const result = find();
            if (result) return result;
            await sleep(150);
        }
        return null;
    }

    function dismissMenu() {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    }

    stop.onclick = () => {
        running = false;
        info.textContent = '중지 요청됨. 이미 전송된 삭제 요청은 취소할 수 없습니다.';
    };

    start.onclick = async () => {
        if (busy) return;
        const match = location.pathname.match(/^\/([A-Za-z0-9_]{1,15})(?:\/with_replies)?\/?$/);
        const reserved = /^(home|explore|notifications|messages|i|settings|search|compose|login|logout|signup)$/i;
        if (!match || reserved.test(match[1])) {
            info.textContent = '본인 프로필의 게시물(/아이디) 또는 답글(/아이디/with_replies) 탭을 열어주세요.';
            return;
        }
        if (!window.confirm('본인 프로필인지 확인하세요. 본인 게시물·답글을 삭제하고 리포스트를 취소합니다. 글 삭제는 되돌릴 수 없습니다. 시작할까요?')) return;

        const profilePath = location.pathname.replace(/\/$/, '').toLowerCase();
        const username = match[1].toLowerCase();
        const seen = new Set();
        let count = 0;
        let emptyRounds = 0;
        running = busy = true;
        start.disabled = true;
        stop.disabled = false;
        try {
            while (running) {
                if (location.pathname.replace(/\/$/, '').toLowerCase() !== profilePath) {
                    throw new Error('페이지가 변경되어 중지했습니다.');
                }
                if (document.hidden) {
                    info.textContent = '탭이 숨겨져 일시 대기 중입니다. X 탭을 다시 열어주세요.';
                    await sleep(1000);
                    continue;
                }
                let candidate;
                for (const tweet of document.querySelectorAll('[data-testid="tweet"]')) {
                    // Quoted posts can contain status links too: use the timestamp permalink.
                    const link = tweet.querySelector('a[href*="/status/"] time')?.closest('a');
                    const parts = link?.getAttribute('href')?.match(/^\/([^/]+)\/status\/(\d+)/);
                    if (!parts || seen.has(parts[2])) continue;
                    const unretweet = tweet.querySelector('[data-testid="unretweet"]');
                    if (unretweet) { candidate = { tweet, unretweet, id: parts[2] }; break; }
                    if (parts[1].toLowerCase() !== username) {
                        seen.add(parts[2]);
                        continue;
                    }
                    const caret = tweet.querySelector('[data-testid="caret"]');
                    if (caret) { candidate = { tweet, caret, id: parts[2] }; break; }
                }
                if (!candidate) {
                    if (++emptyRounds >= 8) {
                        info.textContent = `${count}개 처리 확인. 추가 게시물을 찾지 못해 중지했습니다. 남은 글이 있다면 다시 시작하세요.`;
                        break;
                    }
                    info.textContent = `${count}개 처리 확인. 다음 게시물 로딩 대기 (${emptyRounds}/8)…`;
                    window.scrollBy(0, Math.max(600, window.innerHeight * 0.8));
                    await sleep(2000);
                    continue;
                }
                emptyRounds = 0;
                const { tweet, caret, unretweet, id } = candidate;
                tweet.scrollIntoView({ block: 'center', behavior: 'instant' });
                await sleep(300);
                if (!running) break;
                if (unretweet) {
                    unretweet.click();
                    const undo = await waitFor(() => findVisible('[data-testid="unretweetConfirm"]'));
                    if (!running) { dismissMenu(); break; }
                    if (!undo) throw new Error('리포스트 취소 메뉴를 찾지 못했습니다.');
                    undo.click();
                    const undone = await waitFor(() => !tweet.isConnected ||
                        Boolean(tweet.querySelector('[data-testid="retweet"]')) &&
                        !tweet.querySelector('[data-testid="unretweet"]'), 12000);
                    if (!running) break;
                    if (!undone) throw new Error('리포스트 취소를 확인하지 못했습니다. 화면을 확인하세요.');
                    seen.add(id);
                    info.textContent = `${++count}개 처리 확인(글 삭제·리포스트 취소)…`;
                    await sleep(1500);
                    continue;
                }
                caret.click();
                const menu = await waitFor(() => findVisible('[role="menu"]'));
                if (!running) { dismissMenu(); break; }
                if (!menu) throw new Error('게시물 메뉴를 열지 못했습니다. X 화면이나 선택자가 변경됐을 수 있습니다.');
                const deleteButton = Array.from(menu.querySelectorAll('[role="menuitem"]'))
                    .find(el => /^(Delete|삭제)(\s+(post|게시물|트윗))?$/i.test(el.textContent.trim()));
                if (!deleteButton) {
                    seen.add(id);
                    dismissMenu();
                    await sleep(300);
                    continue;
                }
                deleteButton.click();
                const confirm = await waitFor(() => findVisible('[data-testid="confirmationSheetConfirm"]'));
                if (!running) { dismissMenu(); break; }
                if (!confirm) throw new Error('삭제 확인 창을 찾지 못했습니다. 화면을 확인하세요.');
                confirm.click();
                // Never remove React-owned DOM ourselves or count an unconfirmed deletion.
                const removed = await waitFor(() => !tweet.isConnected, 12000);
                if (!running) break;
                if (!removed) throw new Error('삭제 후 게시물이 사라지지 않았습니다. 오류 알림이나 요청 제한을 확인하세요.');
                seen.add(id);
                info.textContent = `${++count}개 처리 확인…`;
                await sleep(1500);
            }
        } catch (error) {
            console.error('[TweetXer]', error);
            info.textContent = `${count}개 처리 확인. ${error.message}`;
            dismissMenu();
        } finally {
            running = busy = false;
            start.disabled = false;
            stop.disabled = true;
        }
    };
})();