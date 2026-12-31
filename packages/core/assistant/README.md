# `@bridge/core/assistant`

Modul murni asisten karier (TRD-07, T-AST-01..05, T-ORC-09):

- `analyzeSkillGap` — deterministik dari `seeker_skills` vs `job_skills`, tanpa LLM & kuota.
- `requestCvAnalysis` — validasi CV + kuota, enqueue `analyze_cv` (202).
- `generateInterviewQuestions` / `getInterviewFeedback` / `careerChat` — panggilan sinkron `backend-ai` dengan konteks tersanitasi, penafian, dan pencatatan pemakaian AI.
- Kuota harian 20 permintaan AI/pengguna/hari (kunci `ai_quota:{userId}:{YYYY-MM-DD}` UTC+7).
