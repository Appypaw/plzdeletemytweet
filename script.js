// ==UserScript==
// @name         TweetXer (Posts, Replies & Reposts)
// @namespace    https://github.com/lucahammer/tweetXer/
// @version      2.7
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
    panel.innerHTML = '<b>TweetXer 2.7</b><p id="tx-info" aria-live="polite">본인 프로필의 게시물 또는 답글 탭에서 시작하세요. 본인 글·답글을 삭제하고 리포스트를 취소합니다.</p><label>작업 <select id="tx-mode"><option value="all">글 삭제 + 리포스트 취소</option><option value="posts">글·답글만 삭제</option><option value="reposts">리포스트만 취소</option></select></label><p></p><button id="tx-start" type="button">시작</button> <button id="tx-stop" type="button" disabled>중지</button>';
    document.body.appendChild(panel);
    const info = panel.querySelector('#tx-info');
    const start = panel.querySelector('#tx-start');
    const stop = panel.querySelector('#tx-stop');
    const mode = panel.querySelector('#tx-mode');
    let running = false;
    let busy = false;
    let activePath = null;
    function checkPage() {
        if (activePath && location.pathname.replace(/\/$/, '').toLowerCase() !== activePath) {
            throw new Error('페이지가 변경되어 중지했습니다.');
        }
    }
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const visible = el => el && el.getClientRects().length > 0;
    const findVisible = selector => Array.from(document.querySelectorAll(selector)).find(visible);

    // Scope controls to the outer post, excluding embedded quoted posts.
    const ownElements = (tweet, selector) => Array.from(tweet.querySelectorAll(selector))
        .filter(el => {
            if (el.closest('[data-testid="tweet"], article') !== tweet) return false;
            // Normal timestamp anchors also have role="link". Only non-anchor
            // link containers inside this post identify embedded quote cards.
            for (let parent = el; parent && parent !== tweet; parent = parent.parentElement) {
                if (parent.matches('[data-testid="quoteTweet"], [role="link"]:not(a)')) return false;
            }
            return true;
        });
    const textOf = el => (el.getAttribute('aria-label') || el.textContent).trim().replace(/\s+/g, ' ');
    const isRepostButton = el => /(?:\breposts?\b|\bretweets?\b|리포스트|리트윗|재게시)/i.test(textOf(el));
    function control(tweet, testid) {
        const legacy = ownElements(tweet, `[data-testid="${testid}"]`)[0];
        if (legacy) return legacy;
        const buttons = ownElements(tweet, 'button');
        if (testid === 'caret') return buttons.find(el => /^(More|더 보기|더보기)$/i.test(textOf(el)));
        if (testid === 'unretweet' || testid === 'retweet') {
            return buttons.find(el => isRepostButton(el) &&
                el.getAttribute('aria-pressed') === (testid === 'unretweet' ? 'true' : 'false'));
        }
        return null;
    }
    function identity(tweet) {
        const link = ownElements(tweet, 'a[href*="/status/"] time')[0]?.closest('a') ||
            ownElements(tweet, 'a[href*="/status/"]').find(el =>
                el.getAttribute('aria-hidden') !== 'true' &&
                /^\/[^/]+\/status\/\d+\/?$/.test(new URL(el.getAttribute('href'), location.origin).pathname));
        if (!link) return null;
        const url = new URL(link.getAttribute('href'), location.origin);
        if (!['x.com', 'twitter.com', location.hostname].includes(url.hostname)) return null;
        const parts = url.pathname.match(/^\/([^/]+)\/status\/(\d+)(?:\/|$)/);
        return parts && { author: parts[1].toLowerCase(), id: parts[2] };
    }
    const tweets = () => Array.from(document.querySelectorAll(
        '[data-testid="primaryColumn"] [data-testid="tweet"], main [data-testid="tweet"], main article'
    )).filter(tweet => !tweet.parentElement?.closest('[data-testid="tweet"], article'));
    const matchingTweets = id => tweets().filter(tweet => identity(tweet)?.id === id);
    const menuAction = (testid, label) => findVisible(`[role="menu"] [data-testid="${testid}"]`) ||
        Array.from(document.querySelectorAll('[role="menu"] [role="menuitem"]'))
            .find(el => visible(el) && label.test(el.textContent.trim().replace(/\s+/g, ' ')));

    const deleteLabel = /^(Delete|삭제)(\s+(post|게시물|트윗))?$/i;
    function deleteConfirmation() {
        const legacy = findVisible('[data-testid="confirmationSheetConfirm"]');
        if (legacy) return legacy;
        return Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]'))
            .filter(visible)
            .filter(dialog => /(?:Delete (?:post|tweet)|(?:게시물|트윗)\s*삭제|삭제하시겠)/i.test(
                Array.from(dialog.querySelectorAll('h1, h2, [role="heading"]')).map(el => el.textContent).join(' ')))
            .flatMap(dialog => Array.from(dialog.querySelectorAll('button, [role="button"]')))
            .find(el => visible(el) && deleteLabel.test(textOf(el)));
    }

    async function waitFor(find, timeout = 6000) {
        const deadline = Date.now() + timeout;
        while (running && Date.now() < deadline) {
            checkPage();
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
        const action = mode.value;
        const description = mode.options[mode.selectedIndex].text;
        if (!window.confirm(`본인 프로필인지 확인하세요. 선택한 작업: ${description}. 글 삭제는 되돌릴 수 없습니다. 시작할까요?`)) return;

        const profilePath = location.pathname.replace(/\/$/, '').toLowerCase();
        activePath = profilePath;
        const username = match[1].toLowerCase();
        const seen = new Set();
        let count = 0;
        let emptyRounds = 0;
        running = busy = true;
        start.disabled = mode.disabled = true;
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
                for (const tweet of tweets()) {
                    const post = identity(tweet);
                    if (!post) continue;
                    const unretweet = control(tweet, 'unretweet');
                    if (action !== 'posts' && unretweet && !seen.has(`repost:${post.id}`)) {
                        candidate = { tweet, unretweet, id: post.id }; break;
                    }
                    if (action === 'reposts' || post.author !== username || seen.has(`post:${post.id}`)) continue;
                    const caret = control(tweet, 'caret');
                    if (caret) { candidate = { tweet, caret, id: post.id }; break; }
                }
                if (!candidate) {
                    if (++emptyRounds >= 8) {
                        const loaded = tweets();
                        const identified = loaded.filter(identity).length;
                        info.textContent = `${count}개 처리 확인. 추가 대상을 찾지 못해 중지했습니다. (화면 게시물 ${loaded.length}개, 식별 ${identified}개, 프로필 @${username})`;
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
                checkPage();
                if (!tweet.isConnected) continue;
                if (unretweet) {
                    unretweet.click();
                    const undo = await waitFor(() => menuAction('unretweetConfirm', /^(Undo (repost|retweet)|리포스트 취소|리트윗 취소|재게시 취소)$/i));
                    if (!running) { dismissMenu(); break; }
                    if (!undo) throw new Error('리포스트 취소 메뉴를 찾지 못했습니다.');
                    undo.click();
                    const undone = await waitFor(() => {
                        const current = matchingTweets(id);
                        return current.length === 0 || current.every(item =>
                            control(item, 'retweet') && !control(item, 'unretweet'));
                    }, 12000);
                    if (!running) break;
                    if (!undone) throw new Error('리포스트 취소를 확인하지 못했습니다. 화면을 확인하세요.');
                    seen.add(`repost:${id}`);
                    info.textContent = `${++count}개 처리 확인(글 삭제·리포스트 취소)…`;
                    await sleep(1500);
                    continue;
                }
                caret.click();
                const menu = await waitFor(() => findVisible('[role="menu"]'));
                if (!running) { dismissMenu(); break; }
                if (!menu) throw new Error('게시물 메뉴를 열지 못했습니다. X 화면이나 선택자가 변경됐을 수 있습니다.');
                const deleteButton = menuAction('delete', deleteLabel);
                if (!deleteButton) {
                    throw new Error('본인 게시물 메뉴에서 삭제 항목을 찾지 못했습니다. 화면 언어와 메뉴를 확인하세요.');
                }
                deleteButton.click();
                const confirm = await waitFor(deleteConfirmation);
                if (!running) { dismissMenu(); break; }
                if (!confirm) throw new Error('삭제 확인 창을 찾지 못했습니다. 화면을 확인하세요.');
                confirm.click();
                // Never remove React-owned DOM ourselves or count an unconfirmed deletion.
                const removed = await waitFor(() => matchingTweets(id).length === 0, 12000);
                if (!running) break;
                if (!removed) throw new Error('삭제 후 게시물이 사라지지 않았습니다. 오류 알림이나 요청 제한을 확인하세요.');
                seen.add(`post:${id}`);
                info.textContent = `${++count}개 처리 확인…`;
                await sleep(1500);
            }
        } catch (error) {
            console.error('[TweetXer]', error);
            info.textContent = `${count}개 처리 확인. ${error.message}`;
            dismissMenu();
        } finally {
            activePath = null;
            running = busy = false;
            start.disabled = mode.disabled = false;
            stop.disabled = true;
        }
    };
})();