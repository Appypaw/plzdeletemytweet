# TweetXer — Posts, Replies & Reposts

Based on [TweetXer](https://github.com/lucahammer/tweetXer) by Luca Hammer.

## 사용 방법

1. [script.js](script.js)의 전체 코드를 유저스크립트 관리자에 등록하거나 X 페이지의 개발자 콘솔에서 실행하세요.
2. 본인 프로필의 **게시물** (`https://x.com/아이디`) 또는 **답글** (`https://x.com/아이디/with_replies`) 탭을 여세요. 답글까지 정리하려면 답글 탭에서 실행하세요.
3. 작업을 **글 삭제 + 리포스트 취소**, **글·답글만 삭제**, **리포스트만 취소** 중에서 선택하고 **시작**을 누른 뒤 확인창의 내용을 확인하세요. 탭을 열어 둔 채 기다리세요. **중지**로 추가 처리를 멈출 수 있습니다.

본인 게시물과 답글(멘션 포함)은 삭제하고, 본인이 한 리포스트는 취소합니다. 다른 사람이 나를 멘션한 게시물은 삭제할 수 없습니다. 알림의 All 탭에서는 실행되지 않습니다.

삭제한 글은 복구할 수 없습니다. 화면에 로드된 항목을 순서대로 처리하며, 더 찾지 못하면 중지합니다. 남은 항목이 있다면 다시 실행하세요. X 화면 변경이나 요청 제한으로 중지될 수 있습니다.

## Usage

Install the complete [script.js](script.js) in a userscript manager, or run it in the developer console on X. Open your own profile’s Posts or Replies tab; use `/your_username/with_replies` to include replies. Choose all actions, posts/replies only, or reposts only, then click **시작** (Start) and confirm. Keep the tab visible; **중지** stops further processing.

Deletes your own posts and replies, including mentions you wrote, and undoes your reposts. It cannot delete other people’s mentions of you. The notifications All tab is not supported. Deleted posts cannot be restored. Only loaded items are processed; rerun if items remain. X UI changes or rate limits may interrupt processing.

## Validation

Run `npm ci` and `npm test` (Node.js 22 or newer). Tests cover repost-only mode with localized menu fallback, quoted-post isolation, deletion verification across DOM re-renders, and stopping before confirmation. Current X markup was inspected in Firefox: article/permalink discovery, More → Delete menu, and the delete dialog were checked without confirming deletion. Actual deletion requests and live repost cancellation have not been verified.

Version 2.7 supports the new X UI without tweet test IDs or time elements, finds More/repost buttons by accessible labels and pressed state, and identifies the Delete post dialog by its heading and button text. It also reports loaded/identified post counts when no targets are found.

The script scopes actions to the main timeline, accepts absolute status links, excludes quoted-post controls, and supports Korean/English undo-repost menu labels when the test ID is unavailable.

## License

This project maintains the original **NoHarm-draft** license. See [LICENSE](LICENSE).
