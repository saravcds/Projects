# Vani speech coach: setup in your own Claude account

This package contains Vani, an animated speech coach with a novice-to-expert practice path, live Telugu and English transcription, AI coaching, a mock press-conference drill, "Learn from the greats" drills and a speech studio with teleprompter.

## What is in this package

| File | What it is |
|---|---|
| index.html | The Vani page |
| app.js | Vani's logic: practice, feedback, AI coaching, Telugu mode |
| curriculum.js | The 20 practice topics, 9 greats drills, Q&A questions |
| cds-logo.png | Logo |
| SETUP.md | This guide |

## Step 1: Add the speech coach skill (once)

1. Download **telugu-speech-coach.skill** (sent separately).
2. In Claude, open your settings and find the skills section. Upload the file there.
3. Test it: start a new chat and type "Run a mock press conference in Telugu."

## Step 2: Create Vani in your account (about 5 minutes)

1. Use Claude on a laptop, in **Google Chrome**, at claude.ai.
2. Start a **new chat**.
3. Attach these four files: `index.html`, `app.js`, `curriculum.js`, `cds-logo.png`.
4. Copy the message below, paste it into the chat and send it.

```
I have attached the files of a web app called Vani. Please create an artifact from these files exactly as they are, without changing the code:
- index.html as the page
- app.js, curriculum.js and cds-logo.png as files beside it, at the same names

Title it "Vani speech coach" with a microphone icon.

Then give the artifact these capabilities so all its features work:
db, user, downloads, tts, sample, speech, microphone, camera, and ui with claims set to "all".

When it is done, open it for me.
```

5. Claude creates the artifact and opens it. Bookmark it, or find it later in your list of artifacts.

## Step 3: First run (2 minutes)

1. Click anywhere on the page so Vani can greet you.
2. Pick **Level 1 → Introduce yourself**, then **Start speaking now**.
3. Allow the **microphone** when asked. The page may reload once; press Start again.
4. Speak for a minute, press **Stop and get feedback**, then **Get AI coaching**. Allow Claude when asked.
5. To hear Vani in Telugu, choose **వాణి తెలుగులో** under her face.

## If something does not work

| Problem | What to do |
|---|---|
| Claude says it cannot create an artifact from files | Use the web version instead: https://vani-speech-coach.onrender.com (everything except AI coaching and Claude's voice). Tell CDS. |
| No words appear while speaking | Use Chrome on a laptop, allow the microphone, and check the right microphone is selected. The Claude mobile and desktop apps may block the microphone. |
| AI coaching button does not appear | Reload the page. If it still does not show, AI is not available for this artifact in your account; tell CDS. |
| Telugu voice sounds unnatural | Tell CDS. A natural Telugu voice can be added as an upgrade. |

## Privacy

- Scores and drafts are saved in a private area of the page that only you can read.
- Recordings stay in your browser until you download them.
- Live transcription in Chrome uses Google's speech service.
- AI coaching sends your transcript or draft to Claude under your own account.

## Updates

When CDS sends an updated package, repeat Step 2 in the same chat as before (attach the new files and ask Claude to update the existing Vani artifact), or in a new chat to create a fresh copy. Your saved scores stay with the old copy if you create a new one.
