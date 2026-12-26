# CourseMate Web

Next.js frontend for CourseMate.

## Local development

1. Start PostgreSQL and the API from `services/api`.
2. Install frontend dependencies:

```bash
npm install
```

3. Start the frontend:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

The frontend calls `http://localhost:8000` by default. To use a different API, create `.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:8000
```

## Course flow

The Courses workspace uses the real backend API for:

- listing courses;
- creating a course;
- viewing course details, including documents and processing status;
- uploading PDF, PPTX, text and subtitle files up to 10 MiB;
- deleting a course after confirmation.

FastAPI error details are shown in the interface. Upload errors retain their
HTTP status so invalid PDFs (`400`), missing courses (`404`), duplicate files
(`409`), and files over the size limit (`413`) are clear to the user.

## Scenes, music and focus

`app/immersive` holds the moving backgrounds (`shaders.ts`, `stage.ts`), the music
(`sound.ts`, `tags.ts`, `netease.ts`) and one shared state (`store.ts`). `immersive.tsx`
wraps every page from the root layout, so the scene, the song and the timer carry on
between pages. To add a scene, write its GLSL in `shaders.ts`, describe it in
`scenes.ts`, and add its colours to `globals.css` and a picture to `public/scenes`.

`public/fonts` only contains the characters of the five headlines and the clock. A new
headline falls back to a system font until its characters are added.

A pasted NetEase link opens NetEase's own web player; `app/netease-cover` reads its name and cover for the background.
Search and full playback control are optional and need [`tools/music-bridge`](../../tools/music-bridge/README.md).

## Languages

The Chinese text in the code is the key. Components call `const t = useT()` from `app/i18n.tsx` and
write `t("还有 {n} 天", { n })`; code outside components uses `translate()`. The English goes in `app/en.ts`
under the same Chinese text, and `npm test` lists any text without it. Every request sends the chosen
language as `Accept-Language`, and the API translates its messages in `services/api/app/i18n.py`.

## Verification

Course detail pages include a collapsed **Retrieval debug** panel. It calls
`POST /courses/{id}/search` with a query and top_k, and displays the returned
chunks, PDF names, 1-based pages and cosine similarity scores. Scores are not
answer confidence. No chat or LLM generation is included. An empty response may
mean that parsing/backfill has not run; see the
[real-course retrieval runbook](../../docs/REAL_COURSE_RETRIEVAL.md).

```bash
npm run lint
npm test
npm run build
```

## Browser interaction tests

With the API Python requirements installed, stop other services using ports
3000 and 8000, then run:

```bash
npx playwright install chromium --only-shell
npm run test:e2e
```

The pretest builds with Webpack. Playwright then starts the web app and an
isolated in-memory API fixture, runs a separate headless Chromium, and stops the
test services. No real embedding requests or production database writes occur.
The browser tests cover retrieval results, errors, retries, cancellation, responsive
layouts, both languages, and the scenes, music and focus timer. See the [UI QA report](../../docs/RETRIEVAL_UI_QA.md) for screenshots and
the distinction between UI testing and real retrieval quality.
