# Recommend Frontend

영화·TV 추천 서비스의 React 웹 클라이언트입니다. 홈에서 개인화 추천을 탐색하고, AI 채팅에서 추천받은 작품의 줄거리를 비교하거나 조건을 바꿔 다시 추천받을 수 있습니다.

**React 19 · React Router 7 · Axios · Fetch API / SSE · react-scripts 5**

[백엔드 저장소](https://github.com/qlghs8-lang/recommend-backend) · [AI 설정](https://github.com/qlghs8-lang/recommend-backend/blob/main/docs/AI_SETUP.md) · [시연 및 평가 기록](https://github.com/qlghs8-lang/recommend-backend/blob/main/docs/AI_FINAL_ROADMAP.md)

## 빠른 시작

### 프론트엔드 개발 서버

[Dockerfile](Dockerfile)과 같은 Node.js 22 환경을 권장합니다. 백엔드를 먼저 실행한 뒤 프론트엔드 루트에서 다음 명령을 실행하세요.

```powershell
npm ci
npm start
```

브라우저에서 [localhost:3000](http://localhost:3000)을 엽니다. 기본 API 주소는 `http://localhost:8080`입니다. 다른 서버에 연결하려면 시작 전에 PowerShell에서 `$env:REACT_APP_API_BASE_URL`에 API 서버 주소를 지정하고 백엔드의 CORS 허용 출처를 확인하세요.

| `REACT_APP_API_BASE_URL` 설정 | 요청 대상 |
|---|---|
| 미설정 | `http://localhost:8080` |
| 빈 문자열 | 웹 페이지와 같은 출처 |
| 서버 주소 지정 | 지정한 API 서버 |

설정은 시작 또는 빌드 시 반영됩니다. 브라우저에 전달되는 `REACT_APP_*` 변수에 OpenAI 키, TMDB 토큰, JWT 서명 키를 넣지 마세요.

### Docker Compose 데모

Docker Desktop의 Linux 엔진, Docker Compose, Python 3가 필요합니다. 두 저장소를 나란히 두고 **백엔드 저장소 루트**에서 실행하세요. 프론트엔드 폴더 이름이 다르면 첫 명령의 경로를 바꾸세요.

```powershell
python -B scripts/demo.py init --frontend ../recommend-front
python -B scripts/demo.py check
python -B scripts/demo.py up
python -B scripts/demo.py verify
```

[데모 웹](http://127.0.0.1:8088)에서 [데모 계정 안내](https://github.com/qlghs8-lang/recommend-backend/blob/main/docs/AI_DEMO_DEPLOY_2026-12-11.md)에 따라 로그인하세요. 별도 MySQL에 예시 데이터를 사용하며 **기본 설정에서는 AI가 꺼져 있습니다.** 종료할 때는 백엔드에서 `python -B scripts/demo.py down`을 실행합니다.

[nginx 설정](deploy/nginx.conf)은 웹과 API를 같은 주소로 제공합니다. `GET /login`은 React 화면으로, `POST /login`은 인증 API로 연결하며 채팅 스트림의 응답 버퍼링을 끕니다.

## 주요 화면

| 경로 | 기능 | 접근 |
|---|---|---|
| `/`, `/login` | 시작 화면과 로그인 | 공개 |
| `/terms`, `/register`, `/complete` | 약관 확인, 회원가입, 가입 완료 | 공개 |
| `/home` | 개인화 추천과 작품 탐색 | 로그인 |
| `/chat` | AI 추천, 작품 비교, 대화방 관리 | 로그인 |
| `/mypage` | 회원 정보, 비밀번호, 프로필 이미지 관리 | 로그인 |
| `/admin` | 추천 노출과 클릭 통계 확인 | 관리자 |

[추천 노출 처리](src/api/useRecommendationImpressions.js)는 추천 영역이 50% 이상 보일 때 노출을 보고합니다. 관리자 통계에서는 클릭이 발생한 노출의 비율과 반복 클릭 수를 구분합니다.

## AI 채팅 사용법

1. 로그인 후 `/chat`에서 **새 대화**를 선택합니다.
2. “미스터리 영화 세 편을 추천해 줘”처럼 조건을 입력합니다. Enter는 줄바꿈, Ctrl 또는 ⌘ + Enter는 전송입니다. 입력 한도는 UTF-16 기준 2,000단위입니다.
3. 작품이 두 편 이상 표시되면 “2번과 1번의 줄거리를 비교해 줘”라고 이어서 물어보세요. 번호는 직전에 표시한 순서를 기준으로 해석합니다.
4. 새로고침하면 URL의 `?room=...`을 기준으로 저장된 대화를 다시 불러옵니다. **대화 삭제**를 확인하면 해당 방과 메시지가 함께 삭제됩니다.

추천 결과는 서버 카탈로그와 사용자 반응에 따라 달라집니다. 특정 스트리밍 서비스에서 시청할 수 있는지는 보장하지 않습니다.

### 전송과 오류 복구

[채팅 화면](src/components/ChatPage.js)은 대화방과 메시지 이력을 관리하고, [스트림 클라이언트](src/api/chatStream.js)는 인증된 Fetch 요청으로 서버 전송 이벤트(SSE)를 읽습니다.

- **전송** — `POST /api/chat/rooms/{roomId}/streams/{requestId}`로 질문을 보냅니다. 진행 상태를 표시한 뒤 `completed` 이벤트가 오면 서버가 검증하고 저장한 답변을 보여 줍니다.
- **중단** — **답변 중단**을 누르면 같은 경로로 `DELETE`를 요청합니다. 이미 시작한 외부 모델의 생성과 과금이 즉시 멈춘다고 보장할 수 없습니다.
- **연결 오류** — 작성한 질문을 유지합니다. 서버에 답변이 저장됐을 수 있으므로 먼저 대화 기록을 확인하세요. 답변이 없을 때만 재전송을 확인하면 중복을 줄일 수 있습니다.
- **인증 만료** — 다시 로그인하세요. AI 비활성화로 503이 발생하면 백엔드의 AI 설정을 확인하세요.

## 테스트와 빌드

프론트엔드 루트에서 실행합니다.

```powershell
npm test -- --watchAll=false --runInBand
npm run build
```

첫 명령은 Jest 테스트를 한 번 실행합니다. 두 번째 명령은 배포용 정적 파일을 `build/`에 생성합니다.

2026-12-17 로컬 검증에서 13개 테스트 스위트의 141건이 모두 통과했고 배포용 빌드도 성공했습니다. Node API 사용 중단과 Browserslist 데이터 갱신 경고가 있었습니다. 이 검증에는 실제 모델 호출과 Docker 데모 실행이 포함되지 않았습니다.
