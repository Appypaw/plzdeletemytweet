// ==UserScript==
// @name         TweetXer (Delete Only - Posts Tab)
// @namespace    https://github.com/lucahammer/tweetXer/
// @version      2.1
// @description  Posts 탭 기준으로 트윗을 자동 삭제하는 미니멀 스크립트
// @match        https://x.com/*
// @match        https://twitter.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    // 백그라운드 탭에서도 멈추지 않도록 가시성 속임
    Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });
    Object.defineProperty(document, 'hidden', { get: () => false });

    let TweetsXer = {
        dId: "tweetXerMinimal",
        dCount: 0,
        baseUrl: 'https://x.com',
        username: '',

        async init() {
            this.baseUrl = `https://${window.location.hostname}`;
            this.createUI();
        },

        sleep(ms) {
            return new Promise((resolve) => setTimeout(resolve, ms));
        },

        updateInfo(text) {
            const infoEl = document.getElementById("tx-info");
            if (infoEl) infoEl.textContent = text;
        },

        createUI() {
            const div = document.createElement("div");
            div.id = this.dId;
            if (document.getElementById(this.dId)) { document.getElementById(this.dId).remove(); }
            
            div.innerHTML = `
            <style>
                #${this.dId} { z-index: 999999; position: fixed; top: 20px; left: 20px; width: 280px; padding: 15px; background: rgba(29, 161, 242, 0.95); color: white; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,0,0,0.15); font-family: sans-serif; backdrop-filter: blur(5px); }
                #${this.dId} h2 { margin: 0 0 8px 0; font-size: 16px; font-weight: bold; }
                #${this.dId} p { margin: 0 0 12px 0; font-size: 13px; opacity: 0.9; }
                #tx-btn { background-color: white; color: #1DA1F2; border: none; border-radius: 999px; padding: 10px 15px; cursor: pointer; font-weight: bold; width: 100%; transition: 0.2s; }
                #tx-btn:hover { background-color: #f8f9fa; transform: scale(0.98); }
                #tx-close { position: absolute; top: 12px; right: 15px; cursor: pointer; font-size: 14px; font-weight: bold; opacity: 0.7; }
                #tx-close:hover { opacity: 1; }
            </style>
            <div id="tx-close">✕</div>
            <h2>TweetXer</h2>
            <p id="tx-info">Ready to clean your profile.</p>
            <button id="tx-btn" type="button">Tweet Delete</button>
            `;
            document.body.appendChild(div);

            document.getElementById("tx-btn").addEventListener("click", () => this.startDelete(), false);
            document.getElementById("tx-close").addEventListener("click", () => div.remove(), false);
        },

        async startDelete() {
            const btn = document.getElementById('tx-btn');
            if (btn) btn.style.display = 'none';

            const pathParts = window.location.pathname.split('/');
            if (pathParts[1] && !['home', 'explore', 'notifications', 'messages', 'i'].includes(pathParts[1])) {
                this.username = pathParts[1];
            } else {
                this.updateInfo('프로필 페이지로 먼저 이동해주세요!');
                if (btn) btn.style.display = 'block';
                return;
            }

            // 수정됨: with_replies 대신 기본 Posts 탭(/) 경로로 강제 이동하여 내 게시물만 타겟팅
            const targetUrl = `${this.baseUrl}/${this.username}`;
            if (window.location.pathname !== `/${this.username}` && window.location.pathname !== `/${this.username}/` ) {
                this.updateInfo('Posts 탭으로 이동 중...');
                window.location.href = targetUrl;
                await this.sleep(3000); 
            }

            this.updateInfo('삭제를 시작합니다...');
            let consecutiveErrors = 0;
            const maxConsecutiveErrors = 15;
            const more = '[data-testid="tweet"] [data-testid="caret"]';

            while (true) {
                let carets = document.querySelectorAll(more);
                
                if (carets.length === 0) {
                    this.updateInfo('다음 트윗을 불러오는 중...');
                    window.scrollBy(0, 1500); 
                    await this.sleep(2000);
                    
                    carets = document.querySelectorAll(more);
                    if (carets.length === 0) {
                        consecutiveErrors++;
                        if (consecutiveErrors >= maxConsecutiveErrors) {
                            this.updateInfo(`완료! 총 ${this.dCount}개의 트윗을 삭제했습니다.`);
                            break;
                        }
                        continue;
                    }
                }

                consecutiveErrors = 0;

                try {
                    const caret = carets[0];
                    const tweetContainer = caret.closest('[data-testid="cellInnerDiv"]');
                    
                    caret.scrollIntoView({ behavior: 'auto', block: 'center' });
                    window.scrollBy(0, 50); 
                    
                    let unretweet = document.querySelector('[data-testid="unretweet"]');
                    if (unretweet) {
                        unretweet.click();
                        let confirmURT = await this.waitForElemToExist('[data-testid="unretweetConfirm"]', 2000);
                        if (confirmURT) confirmURT.click();
                    } else {
                        caret.click();
                        
                        let menu = await this.waitForElemToExist('[role="menuitem"]', 2000);
                        
                        if (menu && menu.textContent.includes('@')) {
                            caret.click();
                        } else if (menu) {
                            const deleteItems = Array.from(document.querySelectorAll('[role="menuitem"]'));
                            const deleteBtn = deleteItems.find(el => el.textContent.includes('Delete') || el.textContent.includes('삭제') || el.style.color === 'rgb(244, 33, 46)') || deleteItems[0];
                            
                            if (deleteBtn) deleteBtn.click();
                            
                            let confirmation = await this.waitForElemToExist('[data-testid="confirmationSheetConfirm"]', 2000);
                            if (confirmation) confirmation.click();
                        }
                    }

                    this.dCount++;
                    this.updateInfo(`${this.dCount}개의 트윗 삭제됨...`);
                    await this.sleep(800); 
                    
                    if (tweetContainer) tweetContainer.remove();

                } catch (error) {
                    console.error(`삭제 중 에러 발생:`, error);
                    consecutiveErrors++;
                    window.scrollBy(0, 800);
                    await this.sleep(1500);
                }
            }
        },

        async waitForElemToExist(selector, timeout = 3000) {
            const elem = document.querySelector(selector);
            if (elem) return elem;

            return new Promise(resolve => {
                let timer;
                const observer = new MutationObserver(() => {
                    const elem = document.querySelector(selector);
                    if (elem) {
                        clearTimeout(timer);
                        observer.disconnect();
                        resolve(elem);
                    }
                });

                observer.observe(document.body, { subtree: true, childList: true });
                
                timer = setTimeout(() => {
                    observer.disconnect();
                    resolve(null);
                }, timeout);
            });
        }
    };

    setTimeout(() => TweetsXer.init(), 1500);
})();
