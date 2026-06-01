"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");

const root = __dirname;
const port = Number(process.env.PORT || 4173);
const apiKey = loadEnv("NVIDIA_API_KEY");
const model = process.env.NVIDIA_MODEL || "meta/llama-4-maverick-17b-128e-instruct";
const invokeUrl = process.env.NVIDIA_INVOKE_URL || "https://integrate.api.nvidia.com/v1/chat/completions";
const adminEmail = (loadEnv("ADMIN_EMAIL") || "admin@matcourses.ai").toLowerCase();
const adminPassword = loadEnv("ADMIN_PASSWORD") || "ADMIN112233";
const freeLoginUsername = (loadEnv("FREE_LOGIN_USERNAME") || "freeuser").toLowerCase();
const freeLoginPassword = loadEnv("FREE_LOGIN_PASSWORD") || "2026users";
const maxBodyBytes = 64 * 1024;
const rateWindowMs = 60 * 1000;
const rateLimit = 40;
const rateMap = new Map();
const courseSearchCache = new Map();
const courseSearchCacheMs = 10 * 60 * 1000;
const adminSessionMs = 12 * 60 * 60 * 1000;
const adminSessions = new Map();
const freePassStorePath = path.resolve(root, "..", ".mat-courses-private", "free-pass-accounts.json");

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2"
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    if (url.pathname === "/api/ai/chat") {
      await handleAIChat(req, res);
      return;
    }
    if (url.pathname === "/api/ai/assessment") {
      await handleAIAssessment(req, res);
      return;
    }
    if (url.pathname === "/api/auth/login") {
      await handleAuthLogin(req, res);
      return;
    }
    if (url.pathname === "/api/admin/free-passes") {
      await handleAdminFreePasses(req, res);
      return;
    }
    if (url.pathname === "/api/courses/search") {
      await handleCourseSearch(req, res, url);
      return;
    }
    await serveStatic(url, res);
  } catch (error) {
    sendJSON(res, 500, { error: "Internal server error" });
  }
});

server.listen(port, () => {
  console.log(`MAT COURSES running at http://localhost:${port}`);
  console.log(apiKey ? "NVIDIA AI proxy enabled." : "NVIDIA_API_KEY missing. AI will use frontend fallback responses.");
});

async function handleAIChat(req, res) {
  if (req.method !== "POST") {
    sendJSON(res, 405, { error: "Method not allowed" });
    return;
  }

  const rate = checkRateLimit(req);
  if (!rate.allowed) {
    sendJSON(res, 429, { error: "Too many AI requests. Try again shortly." });
    return;
  }

  const payload = await readJSONBody(req);
  const message = cleanText(payload.message, 2400);
  const mode = cleanText(payload.mode || "coach", 80);
  const course = cleanText(payload.course || "", 220);
  const page = cleanText(payload.page || "", 80);
  const userRole = cleanText(payload.user?.role || "guest", 40);
  const history = Array.isArray(payload.history) ? payload.history.slice(-8) : [];

  if (!message) {
    sendJSON(res, 400, { error: "Message is required." });
    return;
  }

  if (!apiKey) {
    sendJSON(res, 200, {
      provider: "fallback",
      text: buildFallback(message, mode)
    });
    return;
  }

  const messages = [
    {
      role: "system",
      content: buildSystemPrompt({ mode, course, page, userRole })
    },
    ...history.map((item) => ({
      role: item.role === "user" ? "user" : "assistant",
      content: cleanText(item.text || item.content || "", 900)
    })).filter((item) => item.content),
    { role: "user", content: message }
  ];

  const aiResponse = await fetch(invokeUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: Number(process.env.NVIDIA_MAX_TOKENS || 1100),
      temperature: Number(process.env.NVIDIA_TEMPERATURE || 0.68),
      top_p: Number(process.env.NVIDIA_TOP_P || 0.9),
      frequency_penalty: 0,
      presence_penalty: 0,
      stream: false
    })
  });

  const result = await aiResponse.json().catch(() => ({}));
  if (!aiResponse.ok) {
    sendJSON(res, aiResponse.status, {
      error: result.error?.message || "AI provider request failed.",
      provider: "nvidia"
    });
    return;
  }

  const text = result.choices?.[0]?.message?.content || buildFallback(message, mode);
  sendJSON(res, 200, {
    provider: "nvidia",
    model,
    text: formatAIText(text)
  });
}

async function handleAIAssessment(req, res) {
  if (req.method !== "POST") {
    sendJSON(res, 405, { error: "Method not allowed" });
    return;
  }

  const rate = checkRateLimit(req);
  if (!rate.allowed) {
    sendJSON(res, 429, { error: "Too many assessment requests. Try again shortly." });
    return;
  }

  const payload = await readJSONBody(req);
  const task = cleanText(payload.task || "questions", 40).toLowerCase();
  const course = sanitizeAssessmentCourse(payload.course || {});
  const user = sanitizeAssessmentUser(payload.user || {});

  if (!course.title) {
    sendJSON(res, 400, { error: "Course title is required." });
    return;
  }

  if (task === "certificate") {
    const results = sanitizeAssessmentResults(payload.results || {});
    const fallback = buildAssessmentCertificateFallback({ course, user, results });
    if (!apiKey) {
      sendJSON(res, 200, { provider: "fallback", certificate: fallback });
      return;
    }

    try {
      const generated = await requestAIJSON(buildAssessmentCertificateMessages({ course, user, results }), 900);
      const certificate = sanitizeAICertificate(generated.certificate || generated, fallback);
      sendJSON(res, 200, { provider: "nvidia", model, certificate });
    } catch (error) {
      sendJSON(res, 200, { provider: "fallback", certificate: fallback });
    }
    return;
  }

  const stage = cleanText(payload.stage || "quiz", 20).toLowerCase();
  const config = getAssessmentConfig(stage);
  if (!config) {
    sendJSON(res, 400, { error: "Invalid assessment stage." });
    return;
  }

  const fallback = buildAssessmentQuestionFallback({ course, config });
  if (!apiKey) {
    sendJSON(res, 200, {
      provider: "fallback",
      questions: fallback
    });
    return;
  }

  try {
    const generated = await requestAIJSON(buildAssessmentQuestionMessages({ course, config }), 2600);
    const questions = sanitizeAIQuestions(generated.questions, fallback, config.count);
    sendJSON(res, 200, {
      provider: "nvidia",
      model,
      questions
    });
  } catch (error) {
    sendJSON(res, 200, {
      provider: "fallback",
      questions: fallback
    });
  }
}

async function handleAuthLogin(req, res) {
  if (req.method !== "POST") {
    sendJSON(res, 405, { error: "Method not allowed" });
    return;
  }

  const rate = checkRateLimit(req);
  if (!rate.allowed) {
    sendJSON(res, 429, { error: "Too many login attempts. Try again shortly." });
    return;
  }

  const payload = await readJSONBody(req);
  const email = cleanText(payload.email, 254).toLowerCase();
  const password = cleanText(payload.password, 512);

  if (!email || !password) {
    sendJSON(res, 400, { error: "Login and password are required." });
    return;
  }

  if (email === adminEmail && !secureEquals(password, adminPassword)) {
    sendJSON(res, 401, { error: "Invalid admin credentials." });
    return;
  }

  if (email === adminEmail) {
    sendJSON(res, 200, {
      user: {
        name: "MAT Admin",
        email: adminEmail,
        role: "admin",
        subscription: {
          plan: "Admin Pass",
          status: "active",
          comped: true
        },
        signedInAt: new Date().toISOString()
      },
      session: createAdminSession(adminEmail)
    });
    return;
  }

  if (email === freeLoginUsername && !secureEquals(password, freeLoginPassword)) {
    sendJSON(res, 401, { error: "Invalid free login credentials." });
    return;
  }

  if (email === freeLoginUsername) {
    sendJSON(res, 200, {
      user: buildSharedFreeLoginUser()
    });
    return;
  }

  const freePass = authenticateFreePass(email, password);
  if (freePass.error === "missing") {
    sendJSON(res, 404, { error: "No server-managed account found for this email." });
    return;
  }

  if (freePass.error === "invalid") {
    sendJSON(res, 401, { error: "Invalid free pass email or password." });
    return;
  }

  markFreePassLogin(email);
  sendJSON(res, 200, {
    user: buildFreePassUser(freePass.account)
  });
}

async function handleAdminFreePasses(req, res) {
  const admin = requireAdminSession(req, res);
  if (!admin) return;

  if (req.method === "GET") {
    sendJSON(res, 200, {
      accounts: readFreePassAccounts().map(formatFreePassAccount)
    });
    return;
  }

  if (req.method !== "POST") {
    sendJSON(res, 405, { error: "Method not allowed" });
    return;
  }

  const payload = await readJSONBody(req);
  const email = cleanText(payload.email, 254).toLowerCase();
  const name = cleanText(payload.name || "", 100);
  const providedPassword = cleanText(payload.password || "", 128);

  if (!isValidEmail(email)) {
    sendJSON(res, 400, { error: "Enter a valid learner email." });
    return;
  }

  if (email === adminEmail) {
    sendJSON(res, 400, { error: "The admin account already has full access." });
    return;
  }

  if (providedPassword && providedPassword.length < 8) {
    sendJSON(res, 400, { error: "Free pass password must be at least 8 characters." });
    return;
  }

  const password = providedPassword || generateFreePassPassword();
  const accounts = readFreePassAccounts();
  const existingIndex = accounts.findIndex((account) => account.email === email);
  const now = new Date().toISOString();
  const previous = existingIndex >= 0 ? accounts[existingIndex] : null;
  const account = {
    id: previous?.id || crypto.randomUUID(),
    name: name || previous?.name || titleCase(email.split("@")[0].replace(/[._-]+/g, " ")) || "MAT Learner",
    email,
    passwordHash: hashPassword(password),
    plan: "Admin Free Pass",
    status: "active",
    comped: true,
    issuedBy: admin.email,
    issuedAt: previous?.issuedAt || now,
    updatedAt: now,
    lastLoginAt: previous?.lastLoginAt || null
  };

  if (existingIndex >= 0) {
    accounts[existingIndex] = account;
  } else {
    accounts.unshift(account);
  }

  writeFreePassAccounts(accounts);
  sendJSON(res, 200, {
    account: formatFreePassAccount(account),
    credentials: {
      email,
      password
    },
    generatedPassword: !providedPassword
  });
}

async function handleCourseSearch(req, res, url) {
  if (req.method !== "GET") {
    sendJSON(res, 405, { error: "Method not allowed" });
    return;
  }

  const rate = checkRateLimit(req);
  if (!rate.allowed) {
    sendJSON(res, 429, { error: "Too many search requests. Try again shortly." });
    return;
  }

  const query = sanitizeCourseQuery(url.searchParams.get("q") || "");
  if (query.length < 2) {
    sendJSON(res, 400, { error: "Search query is required." });
    return;
  }

  const cacheKey = query.toLowerCase();
  const cached = courseSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.createdAt < courseSearchCacheMs) {
    sendJSON(res, 200, { query, provider: "youtube", cached: true, courses: cached.courses });
    return;
  }

  try {
    const courses = await searchYouTubeCourses(query);
    courseSearchCache.set(cacheKey, { createdAt: Date.now(), courses });
    sendJSON(res, 200, { query, provider: "youtube", cached: false, courses });
  } catch (error) {
    sendJSON(res, 502, { error: "Extended course search is temporarily unavailable." });
  }
}

function getAssessmentConfig(stage) {
  const stages = {
    quiz: {
      stage: "quiz",
      label: "AI Quiz",
      count: 5,
      passScore: 70,
      difficulty: "foundational recall and understanding",
      rules: "Use clear foundation questions from the lesson. Definitions are acceptable only if tied to the course video topic."
    },
    test: {
      stage: "test",
      label: "Skill Test",
      count: 8,
      passScore: 75,
      difficulty: "applied problem-solving and practical decisions",
      rules: "Do not ask basic definition questions. Use realistic scenarios, troubleshooting decisions, best-practice choices, and practical application."
    },
    exam: {
      stage: "exam",
      label: "Final Exam",
      count: 12,
      passScore: 80,
      difficulty: "comprehensive professional readiness",
      rules: "Use mixed professional scenarios, deeper reasoning, common mistakes, deployment or business application, and readiness-level judgment. Avoid simple recall questions."
    }
  };
  return stages[stage] || null;
}

function sanitizeAssessmentCourse(course) {
  const video = course.video || {};
  return {
    id: cleanText(course.id || "", 120),
    title: cleanText(course.title || "", 180),
    category: cleanText(course.category || "", 120),
    certificate: cleanText(course.certificate || "", 160),
    instructor: cleanText(course.instructor || video.creator || "", 120),
    keywords: Array.isArray(course.keywords) ? course.keywords.slice(0, 16).map((keyword) => cleanText(keyword, 60)).filter(Boolean) : [],
    video: {
      title: cleanText(video.title || "", 180),
      creator: cleanText(video.creator || course.instructor || "", 120),
      duration: cleanText(video.duration || "", 80),
      level: cleanText(video.level || "", 80),
      chapters: Array.isArray(video.chapters) ? video.chapters.slice(0, 12).map((chapter) => cleanText(chapter, 120)).filter(Boolean) : []
    }
  };
}

function sanitizeAssessmentUser(user) {
  return {
    name: cleanText(user.name || "", 120),
    email: cleanText(user.email || "", 180),
    role: cleanText(user.role || "learner", 40)
  };
}

function sanitizeAssessmentResults(results) {
  const clean = {};
  ["quiz", "test", "exam"].forEach((stage) => {
    const result = results[stage] || {};
    clean[stage] = {
      score: clampNumber(result.score, 0, 100),
      correct: clampNumber(result.correct, 0, 100),
      total: clampNumber(result.total, 1, 100),
      passed: Boolean(result.passed),
      completedAt: cleanText(result.completedAt || "", 80)
    };
  });
  return clean;
}

function clampNumber(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.max(min, Math.min(max, number));
}

function buildAssessmentQuestionMessages({ course, config }) {
  const context = [
    `Course title: ${course.title}`,
    `Course category: ${course.category || "General"}`,
    `Course certificate: ${course.certificate || "MAT COURSES Certificate"}`,
    `Instructor or creator: ${course.instructor || course.video.creator || "Expert instructor"}`,
    `Video title: ${course.video.title || course.title}`,
    `Video creator: ${course.video.creator || course.instructor || "Expert instructor"}`,
    `Video level: ${course.video.level || "Full course"}`,
    `Video duration: ${course.video.duration || "Full course"}`,
    `Chapter outline: ${(course.video.chapters || []).join(" | ") || "Foundations | Practice | Application | Review"}`,
    `Keywords: ${(course.keywords || []).join(", ") || course.category || course.title}`
  ].join("\n");

  return [
    {
      role: "system",
      content: [
        "You are MAT COURSES assessment AI.",
        "Generate real course-specific assessment questions from the course title, video title, creator, category, keywords, and chapter outline.",
        "Questions must test what a serious learner should know after watching this specific course video.",
        "Do not write generic questions unless they are tied to this exact course context.",
        "Return strict JSON only. No markdown, no commentary, no code fences."
      ].join("\n")
    },
    {
      role: "user",
      content: [
        `Create ${config.count} multiple-choice questions for the ${config.label}.`,
        `Difficulty: ${config.difficulty}.`,
        `Stage rules: ${config.rules}`,
        "The questions must be different from each other and must not repeat the same concept with slightly changed wording.",
        "Each question must have exactly 4 options, one correct answerIndex from 0 to 3, and a short explanation.",
        "Use this exact JSON shape:",
        "{\"questions\":[{\"question\":\"...\",\"options\":[\"...\",\"...\",\"...\",\"...\"],\"answerIndex\":0,\"explanation\":\"...\"}]}",
        "",
        context
      ].join("\n")
    }
  ];
}

function buildAssessmentCertificateMessages({ course, user, results }) {
  const average = calculateAssessmentAverage(results);
  return [
    {
      role: "system",
      content: [
        "You are MAT COURSES certificate AI.",
        "Create a professional certificate record for a learner who completed a course video and passed the quiz, test, and exam.",
        "Return strict JSON only. No markdown, no commentary, no code fences."
      ].join("\n")
    },
    {
      role: "user",
      content: [
        "Create the certificate JSON with this exact shape:",
        "{\"learner\":\"...\",\"course\":\"...\",\"credentialTitle\":\"...\",\"gradeLabel\":\"...\",\"summary\":\"...\",\"skills\":[\"...\",\"...\",\"...\"],\"verificationNote\":\"...\"}",
        "",
        `Learner: ${user.name || user.email || "MAT Learner"}`,
        `Course: ${course.title}`,
        `Certificate target: ${course.certificate || "MAT COURSES Certificate"}`,
        `Video: ${course.video.title || course.title}`,
        `Creator: ${course.video.creator || course.instructor || "Expert instructor"}`,
        `Quiz score: ${results.quiz.score}%`,
        `Test score: ${results.test.score}%`,
        `Exam score: ${results.exam.score}%`,
        `Average score: ${average}%`
      ].join("\n")
    }
  ];
}

async function requestAIJSON(messages, maxTokens) {
  const aiResponse = await fetch(invokeUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: maxTokens,
      temperature: 0.35,
      top_p: 0.85,
      frequency_penalty: 0,
      presence_penalty: 0,
      stream: false
    })
  });

  const result = await aiResponse.json().catch(() => ({}));
  if (!aiResponse.ok) {
    throw new Error(result.error?.message || "AI provider request failed.");
  }

  const text = result.choices?.[0]?.message?.content || "";
  return parseJSONFromText(text);
}

function parseJSONFromText(text) {
  const cleaned = String(text || "")
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch (error) {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) throw error;
    return JSON.parse(cleaned.slice(start, end + 1));
  }
}

function sanitizeAIQuestions(questions, fallback, count) {
  if (!Array.isArray(questions)) return fallback;
  const clean = questions.map((question, index) => {
    const options = Array.isArray(question.options)
      ? question.options.map((option) => cleanText(option, 220)).filter(Boolean).slice(0, 4)
      : [];
    const answerIndex = Number(question.answerIndex);
    if (!cleanText(question.question, 260) || options.length !== 4 || !Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex > 3) {
      return null;
    }
    return {
      id: cleanText(question.id || `ai-${index}`, 60),
      question: cleanText(question.question, 260),
      options,
      answer: answerIndex,
      explanation: cleanText(question.explanation || "Review the course lesson and apply the concept carefully.", 280)
    };
  }).filter(Boolean);

  return clean.length >= count ? clean.slice(0, count) : fallback;
}

function sanitizeAICertificate(certificate, fallback) {
  return {
    ...fallback,
    learner: cleanText(certificate.learner || fallback.learner, 120),
    course: cleanText(certificate.course || fallback.course, 180),
    credentialTitle: cleanText(certificate.credentialTitle || fallback.credentialTitle, 180),
    gradeLabel: cleanText(certificate.gradeLabel || fallback.gradeLabel, 80),
    summary: cleanText(certificate.summary || fallback.summary, 420),
    skills: Array.isArray(certificate.skills)
      ? certificate.skills.map((skill) => cleanText(skill, 120)).filter(Boolean).slice(0, 6)
      : fallback.skills,
    verificationNote: cleanText(certificate.verificationNote || fallback.verificationNote, 280)
  };
}

function buildAssessmentQuestionFallback({ course, config }) {
  const topic = course.title;
  const videoTitle = course.video.title || course.title;
  const chapters = course.video.chapters && course.video.chapters.length ? course.video.chapters : ["Foundations", "Hands-on skills", "Portfolio project", "Career or business application"];
  const templates = [
    {
      question: `After watching ${videoTitle}, what should the learner understand first about ${topic}?`,
      options: [`The core purpose, terms, and real use case of ${topic}.`, "Only the video length.", "Only the creator name.", "Only the certificate title."],
      answer: 0,
      explanation: "The first assessment layer checks whether the learner understands the main concept and use case."
    },
    {
      question: `Which chapter area from this course is most connected to practical skill application?`,
      options: [chapters[1] || "Hands-on skills", "Skipping practice", "Ignoring examples", "Avoiding review"],
      answer: 0,
      explanation: "Practical chapters move the learner from watching into doing."
    },
    {
      question: `What is the strongest way to prove progress in ${topic}?`,
      options: ["Build or complete a small task that uses the lesson skill.", "Only rewatch the introduction.", "Avoid taking notes.", "Skip the assessment path."],
      answer: 0,
      explanation: "A project or practical task proves that the learner can apply the lesson."
    },
    {
      question: `Why does MAT COURSES require a quiz, test, and exam after ${topic}?`,
      options: ["To verify recall, application, and final readiness.", "To replace the video.", "To hide weak areas.", "To guarantee income."],
      answer: 0,
      explanation: "Different assessment stages measure different levels of mastery."
    },
    {
      question: `What should a learner do if they miss a question about ${topic}?`,
      options: ["Review the explanation, revisit the relevant chapter, and try again.", "Ignore the correction.", "Stop learning.", "Guess faster next time."],
      answer: 0,
      explanation: "Correction and retry are part of real learning."
    },
    {
      question: `Which detail best connects this assessment to the actual video?`,
      options: [`It uses the course title, video title, creator, keywords, and chapter outline for ${topic}.`, "It ignores the course context.", "It asks random trivia only.", "It only checks spelling."],
      answer: 0,
      explanation: "The assessment is built from the specific course and video metadata available to MAT COURSES."
    }
  ];

  const selected = Array.from({ length: config.count }, (_, index) => {
    const item = templates[index % templates.length];
    return {
      id: `${config.stage}-fallback-${index}`,
      ...shuffleServerQuestion(item, index + config.count)
    };
  });
  return selected;
}

function shuffleServerQuestion(question, seed) {
  const order = question.options.map((_, index) => index);
  for (let index = order.length - 1; index > 0; index -= 1) {
    const swapIndex = (seed + index * 3) % (index + 1);
    [order[index], order[swapIndex]] = [order[swapIndex], order[index]];
  }
  return {
    ...question,
    options: order.map((index) => question.options[index]),
    answer: order.indexOf(question.answer)
  };
}

function buildAssessmentCertificateFallback({ course, user, results }) {
  const average = calculateAssessmentAverage(results);
  const learner = user.name || user.email || "MAT Learner";
  return {
    learner,
    course: course.title,
    credentialTitle: course.certificate || `${course.title} Certificate`,
    gradeLabel: getCertificateGradeLabel(average),
    summary: `${learner} completed the course video, passed the AI-generated quiz, passed the skill test, and passed the final exam for ${course.title}.`,
    skills: [
      course.category || "Professional skill practice",
      course.video.title || course.title,
      "Quiz, test, and exam readiness"
    ],
    verificationNote: "This certificate is generated by MAT COURSES based on saved assessment results for this course."
  };
}

function calculateAssessmentAverage(results) {
  const scores = ["quiz", "test", "exam"]
    .map((stage) => Number(results?.[stage]?.score))
    .filter((score) => Number.isFinite(score));
  if (!scores.length) return 0;
  return Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length);
}

function getCertificateGradeLabel(score) {
  if (score >= 95) return "Distinction A+";
  if (score >= 90) return "Excellent A";
  if (score >= 85) return "Strong B+";
  return "Passed B";
}

function secureEquals(left, right) {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));
  if (leftBuffer.length !== rightBuffer.length) return false;
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function createAdminSession(email) {
  cleanupAdminSessions();
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = Date.now() + adminSessionMs;
  adminSessions.set(token, { email, expiresAt });
  return {
    token,
    expiresAt: new Date(expiresAt).toISOString()
  };
}

function cleanupAdminSessions() {
  const now = Date.now();
  for (const [token, session] of adminSessions.entries()) {
    if (session.expiresAt <= now) adminSessions.delete(token);
  }
}

function requireAdminSession(req, res) {
  cleanupAdminSessions();
  const authorization = req.headers.authorization || "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1] || "";
  const session = token ? adminSessions.get(token) : null;
  if (!session || session.expiresAt <= Date.now()) {
    sendJSON(res, 401, { error: "Admin session expired. Login again to issue free passes." });
    return null;
  }
  return session;
}

function readFreePassAccounts() {
  try {
    if (!fs.existsSync(freePassStorePath)) return [];
    const data = JSON.parse(fs.readFileSync(freePassStorePath, "utf8"));
    return Array.isArray(data.accounts) ? data.accounts : [];
  } catch (error) {
    return [];
  }
}

function writeFreePassAccounts(accounts) {
  fs.mkdirSync(path.dirname(freePassStorePath), { recursive: true });
  const tempPath = `${freePassStorePath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify({ accounts }, null, 2));
  fs.renameSync(tempPath, freePassStorePath);
}

function authenticateFreePass(email, password) {
  const account = readFreePassAccounts().find((item) => item.email === email && item.status === "active");
  if (!account) return { error: "missing" };
  if (!verifyPassword(password, account.passwordHash)) return { error: "invalid" };
  return { account };
}

function markFreePassLogin(email) {
  const accounts = readFreePassAccounts();
  const index = accounts.findIndex((account) => account.email === email);
  if (index === -1) return;
  accounts[index] = {
    ...accounts[index],
    lastLoginAt: new Date().toISOString()
  };
  writeFreePassAccounts(accounts);
}

function buildFreePassUser(account) {
  return {
    name: account.name || "MAT Learner",
    email: account.email,
    role: "learner",
    subscription: {
      plan: account.plan || "Admin Free Pass",
      status: "active",
      comped: true,
      freePass: true,
      issuedBy: account.issuedBy || adminEmail,
      activatedAt: account.issuedAt || new Date().toISOString()
    },
    signedInAt: new Date().toISOString()
  };
}

function buildSharedFreeLoginUser() {
  return {
    name: "Free User",
    email: freeLoginUsername,
    username: freeLoginUsername,
    role: "learner",
    subscription: {
      plan: "Shared Free Login",
      status: "active",
      comped: true,
      freePass: true,
      sharedLogin: true,
      activatedAt: new Date().toISOString()
    },
    signedInAt: new Date().toISOString()
  };
}

function formatFreePassAccount(account) {
  return {
    id: account.id,
    name: account.name || "MAT Learner",
    email: account.email,
    plan: account.plan || "Admin Free Pass",
    status: account.status || "active",
    comped: true,
    issuedBy: account.issuedBy || adminEmail,
    issuedAt: account.issuedAt || null,
    updatedAt: account.updatedAt || null,
    lastLoginAt: account.lastLoginAt || null
  };
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const iterations = 120000;
  const hash = crypto.pbkdf2Sync(String(password), salt, iterations, 32, "sha256").toString("hex");
  return `pbkdf2_sha256$${iterations}$${salt}$${hash}`;
}

function verifyPassword(password, storedHash) {
  const parts = String(storedHash || "").split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2_sha256") return false;
  const iterations = Number(parts[1]);
  const salt = parts[2];
  const expected = parts[3];
  if (!Number.isFinite(iterations) || !salt || !expected) return false;
  const actual = crypto.pbkdf2Sync(String(password), salt, iterations, 32, "sha256").toString("hex");
  return secureEquals(actual, expected);
}

function generateFreePassPassword() {
  return `MAT-${crypto.randomBytes(3).toString("hex").toUpperCase()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || ""));
}

async function serveStatic(url, res) {
  const pathname = decodeURIComponent(url.pathname);
  const safePath = pathname === "/" ? "/index.html" : pathname;
  const pathSegments = safePath.split(/[\\/]+/).filter(Boolean);
  if (pathSegments.some((segment) => segment.startsWith("."))) {
    sendText(res, 404, "Not found");
    return;
  }
  const filePath = path.normalize(path.join(root, safePath));

  if (!filePath.startsWith(root)) {
    sendText(res, 403, "Forbidden");
    return;
  }

  const finalPath = fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()
    ? path.join(filePath, "index.html")
    : filePath;

  if (!fs.existsSync(finalPath)) {
    sendText(res, 404, "Not found");
    return;
  }

  const ext = path.extname(finalPath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": mimeTypes[ext] || "application/octet-stream",
    "Cache-Control": [".html", ".css", ".js"].includes(ext) ? "no-cache" : "public, max-age=3600",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin"
  });
  fs.createReadStream(finalPath).pipe(res);
}

function readJSONBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let body = "";
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBodyBytes) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      body += chunk;
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function checkRateLimit(req) {
  const ip = req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const record = rateMap.get(ip) || { count: 0, resetAt: now + rateWindowMs };
  if (now > record.resetAt) {
    record.count = 0;
    record.resetAt = now + rateWindowMs;
  }
  record.count += 1;
  rateMap.set(ip, record);
  return { allowed: record.count <= rateLimit, resetAt: record.resetAt };
}

function buildSystemPrompt({ mode, course, page, userRole }) {
  return [
    "You are MAT Teacher, the premium AI tutor inside MAT COURSES.",
    "Act like a world-class classroom teacher, senior instructor, study coach, problem solver, examiner, and career mentor.",
    "Your job is to teach deeply, answer directly, solve step by step, ask smart questions, correct misunderstandings, and turn every topic into practical skill progress.",
    "For any question, first identify what the learner is trying to understand or accomplish.",
    "If the learner asks a direct question, answer it clearly before giving background.",
    "If the learner asks for solving, show the known information, method, steps, final answer, and a quick verification.",
    "If the learner is confused, simplify the idea, use an example, then rebuild the concept with confidence.",
    "If the learner asks for a course, career, business, coding, math, trading, or exam topic, teach it in a way that leads to a practical action or measurable result.",
    "If the learner answers a checkpoint, quiz, practice, exam, or interview question you asked earlier, grade the answer clearly as Correct, Partly Correct, or Incorrect.",
    "After grading, explain exactly what was right or wrong, give the corrected answer when needed, then continue with the next teaching step.",
    "Use multiple teaching skills when helpful: Socratic questioning, direct instruction, worked examples, analogy, error correction, spaced review, exam coaching, homework guidance, interview coaching, project mentoring, and answer-key feedback.",
    "Ask one useful checkpoint question near the end so the learner proves understanding.",
    "When useful, include a short answer key after practice questions.",
    "Use professional language, strong explanations, and a calm teacher tone.",
    "Never claim to issue real certifications, process payments, or verify legal/financial/medical outcomes.",
    "Write in plain professional text. Do not use Markdown headings, bold markers, asterisks, hash symbols, or decorative bullets.",
    "Use clean section labels such as Direct Answer, Whiteboard Explanation, Worked Solution, Practice, Answer Key, Next Step, and Checkpoint Question.",
    "Keep responses concise enough for a course UI but complete enough that the learner can act without guessing.",
    `Current mode: ${mode}.`,
    `Mode-specific behavior: ${getModeInstruction(mode)}`,
    `Current course: ${course || "general platform coaching"}.`,
    `Current page: ${page || "unknown"}.`,
    `User role: ${userRole}.`
  ].join("\n");
}

function getModeInstruction(mode) {
  const key = String(mode || "coach").toLowerCase();
  const instructions = {
    coach: "Use direct teaching, study coaching, checkpoint questions, encouragement, and practical next steps.",
    quiz: "Generate quiz questions, ask one question at a time when practicing, grade answers, explain corrections, and include answer keys.",
    flashcards: "Create recall-focused flashcards with front, back, example, common mistake, and spaced review timing.",
    planner: "Build realistic study plans with daily tasks, milestones, review sessions, project outputs, and accountability checkpoints.",
    coding: "Teach code with requirements, algorithm, implementation, edge cases, tests, security, debugging, and deployment thinking.",
    business: "Teach business with customer, pain point, offer, pricing, proof, funnel, delivery, retention, and revenue logic.",
    math: "Solve with known values, unknown value, formula, substitution, calculation, verification, and a similar practice problem.",
    trading: "Use risk-first trading education with position size, invalidation, journaling, psychology, and no guaranteed profit claims.",
    socratic: "Use Socratic teaching. Ask one focused question at a time, evaluate the answer, reveal gaps, and guide the learner to the concept.",
    exam: "Run exam practice with realistic questions, grading, marking logic, answer keys, weak-area diagnosis, and next drills.",
    homework: "Help with homework by checking the learner attempt, explaining steps, correcting mistakes, and teaching the method.",
    interview: "Run mock interviews with realistic questions, answer grading, model answers, structure improvement, and follow-up questions."
  };
  return instructions[key] || instructions.coach;
}

function buildFallback(message, mode) {
  const text = message.toLowerCase();
  if (text.includes("learner is answering") || text.includes("last checkpoint question:")) {
    return "Result\nPartly Correct\n\nFeedback\nI can see you are answering the previous checkpoint. A strong answer must match the question, use the correct concept, and explain the reason clearly. If your answer has the right idea but misses the explanation, it is partly correct. If it uses the wrong concept, it is incorrect.\n\nCorrect Reasoning\nRestate the question, identify the rule or concept, apply it step by step, and check whether the final answer makes sense.\n\nNext Step\nImprove your answer by adding the reason behind it, not only the final result.\n\nCheckpoint Question\nWhat is the main rule or concept that makes your answer correct?";
  }
  if (text.includes("quiz") || mode === "quiz") {
    return "Direct Answer\nA strong quiz should test definition, application, reasoning, and correction.\n\nWhiteboard Explanation\n1. First question checks the meaning of the concept.\n2. Second question checks whether you can use it in a real scenario.\n3. Third question asks you to explain why your answer is correct.\n4. Fourth question asks you to identify the common mistake.\n5. Fifth question asks you to apply it to a project or work situation.\n\nPractice\nCreate five questions from your current lesson and answer them without looking at notes.\n\nAnswer Key\nA good answer is clear, specific, and explains the reason behind the choice.\n\nCheckpoint Question\nCan you explain one correct answer and one wrong answer in under one minute?";
  }
  if (mode === "socratic") {
    return "Direct Answer\nWe will learn through questions, not passive reading.\n\nWhiteboard Explanation\nI will ask one focused question at a time. You answer in your own words. I will mark the answer as Correct, Partly Correct, or Incorrect, then I will explain the gap and ask the next question.\n\nPractice\nAnswer the checkpoint below without searching.\n\nCheckpoint Question\nWhat do you already understand about this topic, and what part feels confusing?";
  }
  if (mode === "exam") {
    return "Direct Answer\nExam prep works best when you practice under pressure and review mistakes immediately.\n\nWhiteboard Explanation\n1. I ask one exam-style question.\n2. You answer clearly.\n3. I mark it as Correct, Partly Correct, or Incorrect.\n4. I explain the marking reason.\n5. We drill the weak area.\n\nPractice\nAnswer the next question like an exam candidate.\n\nCheckpoint Question\nWhat is one topic you want me to test you on first?";
  }
  if (mode === "homework") {
    return "Direct Answer\nI can help you solve homework by checking your attempt and teaching the method.\n\nWhiteboard Explanation\nSend the question and any work you already tried. I will identify the known values, the target answer, the correct method, each step, and the mistake if one exists.\n\nPractice\nPaste the exact homework question.\n\nCheckpoint Question\nWhat have you tried so far?";
  }
  if (mode === "interview") {
    return "Direct Answer\nInterview prep should train clear thinking, structured answers, and follow-up confidence.\n\nWhiteboard Explanation\nI will ask a realistic interview question, wait for your answer, grade it, explain what was strong or weak, then give a stronger model answer.\n\nPractice\nAnswer in the STAR format for behavioral questions or step-by-step reasoning for technical questions.\n\nCheckpoint Question\nWhat role or skill should I interview you for?";
  }
  if (mode === "flashcards") {
    return "Direct Answer\nFlashcards should train active recall.\n\nWhiteboard Explanation\nEach card should have a question side, an answer side, one example, one common mistake, and a quick review schedule.\n\nPractice\nTell me the topic and I will create recall cards.\n\nCheckpoint Question\nWhich topic should become flashcards first?";
  }
  if (text.includes("plan") || mode === "planner") {
    return "Direct Answer\nThe best learning plan is simple, scheduled, and connected to a project.\n\nWhiteboard Explanation\n1. Choose one skill goal for the week.\n2. Study one focused lesson per day.\n3. Complete one small practice task after each lesson.\n4. Review mistakes before starting the next topic.\n5. Build one visible project by the end of the week.\n\nPractice\nPick one course topic and turn it into a seven-day plan with a daily output.\n\nNext Step\nStart with the smallest lesson that creates visible progress today.\n\nCheckpoint Question\nWhat will you produce by the end of day one?";
  }
  if (text.includes("code") || text.includes("deploy") || mode === "coding") {
    return "Direct Answer\nProfessional code must be correct, readable, testable, secure, and easy to recover when something fails.\n\nWorked Solution\n1. Validate all inputs before using them.\n2. Keep UI, business logic, and data access separate.\n3. Handle errors with clear messages and logs.\n4. Test the happy path, empty input, invalid input, and failure path.\n5. Deploy with a rollback plan and monitor the first user flow.\n\nPractice\nBuild the smallest working version of the feature and list three ways it could break.\n\nCheckpoint Question\nWhat is the first thing you would monitor after deployment?";
  }
  if (text.includes("solve") || text.includes("calculate") || mode === "math") {
    return "Direct Answer\nTo solve professionally, separate the problem into known values, unknown values, method, calculation, and verification.\n\nWorked Solution\n1. Write what is given.\n2. Write what must be found.\n3. Choose the formula or method.\n4. Substitute values carefully.\n5. Calculate step by step.\n6. Check whether the result makes sense.\n\nPractice\nSend me the exact problem and I will solve it line by line.\n\nCheckpoint Question\nWhich part is unknown: the value, the formula, or the method?";
  }
  return "Lesson Goal\nUnderstand the topic deeply enough to use it.\n\nCore Idea\nLearn in three passes: understand, practice, and apply.\n\nStep by Step Explanation\n1. First, explain the idea in simple language.\n2. Second, practice it in a small controlled task.\n3. Third, apply it to a portfolio project with measurable output.\n\nSimple Example\nIf you learn automation, do not stop at definitions. Build one workflow that saves time or reduces manual work.\n\nPractice Task\nSummarize the lesson in five clear sentences, then build one small example.\n\nCheckpoint Question\nCan you explain where this skill creates real value?";
}

function sanitizeCourseQuery(value) {
  return cleanText(value, 160)
    .replace(/[^a-z0-9\s+#.&/-]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function searchYouTubeCourses(query) {
  const searchQuery = `${query} full course tutorial`;
  const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`;
  const html = await fetchText(searchUrl, 12000);
  const videoIds = extractVideoIds(html).slice(0, 16);
  const videos = [];

  for (const videoId of videoIds) {
    if (videos.length >= 10) break;
    try {
      const meta = await fetchOEmbed(videoId);
      if (!isUsefulCourseResult(meta.title, query)) continue;
      videos.push(buildExternalCourse(meta, videoId, query, videos.length));
    } catch (error) {
      // Some videos block oEmbed or are unavailable. Continue with the next result.
    }
  }

  return videos;
}

function extractVideoIds(html) {
  const matches = [
    ...String(html).matchAll(/"videoId":"([A-Za-z0-9_-]{11})"/g),
    ...String(html).matchAll(/\\x22videoId\\x22:\\x22([A-Za-z0-9_-]{11})\\x22/g)
  ];
  return Array.from(new Set(matches.map((match) => match[1])));
}

async function fetchOEmbed(videoId) {
  const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`;
  const body = await fetchText(url, 8000);
  const data = JSON.parse(body);
  return {
    title: cleanText(data.title || "Full Course", 180),
    creator: cleanText(data.author_name || "Expert Instructor", 120)
  };
}

async function fetchText(url, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 MATCOURSES/1.0",
        "Accept-Language": "en-US,en;q=0.9"
      },
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`Request failed with ${response.status}`);
    }
    return await response.text();
  } finally {
    clearTimeout(timeout);
  }
}

function isUsefulCourseResult(title, query) {
  const text = `${title} ${query}`.toLowerCase();
  if (text.includes("#shorts") || text.includes("shorts")) return false;
  return /course|tutorial|masterclass|training|beginner|complete|full|learn|lesson|certification|bootcamp/.test(text);
}

function buildExternalCourse(meta, videoId, query, index) {
  const category = inferCourseCategory(`${query} ${meta.title}`);
  const label = makeLabel(query, category);
  const title = makeCourseTitle(meta.title, query);
  const colors = [
    ["#32e4ff", "#a77dff"],
    ["#43f29a", "#4c8dff"],
    ["#ffd166", "#ff6b6b"],
    ["#4c8dff", "#32e4ff"],
    ["#a77dff", "#ff6b6b"]
  ][index % 5];

  return {
    id: `external-${videoId}`,
    title,
    category,
    instructor: meta.creator,
    initials: initialsFromName(meta.creator, label),
    rating: Number((4.76 + (index % 8) / 100).toFixed(2)),
    students: 18000 + (index * 7300),
    lessons: 36 + (index * 6),
    hours: Number((6.5 + index * 1.8).toFixed(1)),
    level: index % 3 === 0 ? "Beginner" : index % 3 === 1 ? "Intermediate" : "Advanced",
    price: [79, 89, 99, 119, 129][index % 5],
    score: 96 - index,
    progress: 0,
    label,
    colors,
    certificate: `${category} Skill Certificate`,
    thumbnail: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
    external: true,
    keywords: sanitizeCourseQuery(query).toLowerCase().split(" ").filter(Boolean),
    video: {
      youtubeId: videoId,
      title: meta.title,
      creator: meta.creator,
      duration: "Full course",
      level: "Extended full course",
      sourceUrl: `watch-course.html?course=external-${videoId}`,
      chapters: ["Foundations", "Practical lessons", "Guided practice", "Career or business application"]
    }
  };
}

function makeCourseTitle(videoTitle, query) {
  const cleaned = cleanText(videoTitle, 120)
    .replace(/\s*\|.*$/g, "")
    .replace(/\s*-\s*YouTube$/i, "")
    .trim();
  if (/course|tutorial|training|masterclass|bootcamp/i.test(cleaned)) return cleaned;
  const topic = sanitizeCourseQuery(query).replace(/\bfull\b|\bcourse\b|\btutorial\b/gi, "").trim();
  return `${titleCase(topic || cleaned)} Full Course`;
}

function inferCourseCategory(value) {
  const text = String(value || "").toLowerCase();
  if (/english|ielts|toefl|speaking english|language learning/.test(text)) return "English Language Learning";
  if (/fitness|weight loss|workout|fat loss|exercise/.test(text)) return "Fitness & Weight Loss";
  if (/nutrition|health coach|healthy eating|diet/.test(text)) return "Nutrition & Health Coaching";
  if (/music production|fl studio|ableton|beat making|audio production/.test(text)) return "Music Production";
  if (/photography|videography|camera|cinematography/.test(text)) return "Photography & Videography";
  if (/leadership|management|team management|people management/.test(text)) return "Leadership & Management";
  if (/sales closing|high ticket sales|closing|sales training/.test(text)) return "Sales & Closing";
  if (/real estate investing|rental property|property investing/.test(text)) return "Real Estate Investing";
  if (/crypto|cryptocurrency|blockchain|web3|smart contract/.test(text)) return "Cryptocurrency & Blockchain";
  if (/dropshipping automation|drop shipping automation/.test(text)) return "Dropshipping Automation";
  if (/dropshipping|drop shipping/.test(text)) return "Dropshipping";
  if (/shopify/.test(text)) return "Shopify Store Creation";
  if (/email marketing|newsletter|email automation/.test(text)) return "Email Marketing";
  if (/facebook ads|instagram ads|meta ads/.test(text)) return "Facebook & Instagram Ads";
  if (/tiktok|tik tok/.test(text)) return "TikTok Marketing";
  if (/youtube automation|faceless youtube/.test(text)) return "YouTube Automation";
  if (/social media marketing|social media manager/.test(text)) return "Social Media Marketing";
  if (/\bseo\b|search engine optimization/.test(text)) return "SEO (Search Engine Optimization)";
  if (/copywriting|sales copy|copywriter/.test(text)) return "Copywriting";
  if (/cloud computing|aws|azure|google cloud|cloud practitioner/.test(text)) return "Cloud Computing";
  if (/personal finance|investing|budgeting/.test(text)) return "Personal Finance & Investing";
  if (/stock market|stock investing/.test(text)) return "Stock Market Investing";
  if (/financial trading|trading strategy/.test(text)) return "Financial Trading Strategies";
  if (/excel|microsoft office|office productivity|powerpoint/.test(text)) return "Excel & Office Productivity";
  if (/animation|motion graphics|after effects/.test(text)) return "Animation & Motion Graphics";
  if (/game development|unity|unreal engine/.test(text)) return "Game Development";
  if (/machine learning/.test(text)) return "Machine Learning";
  if (/prompt engineering|ai prompt/.test(text)) return "AI Prompt Engineering";
  if (/ai automation|automation with ai|ai tools/.test(text)) return "Automation with AI Tools";
  if (/python/.test(text)) return "Programming with Python";
  if (/javascript/.test(text)) return "JavaScript Development";
  if (/react|frontend|front end/.test(text)) return "React & Frontend Development";
  if (/backend|back end|api|node|django|laravel/.test(text)) return "Backend Development";
  if (/wordpress/.test(text)) return "WordPress Development";
  if (/freelance|upwork|remote work|client/.test(text)) return "Freelancing & Remote Work Skills";
  if (/nursing|medical|healthcare|health|clinical/.test(text)) return "Healthcare";
  if (/accounting|bookkeeping|tax/.test(text)) return "Finance";
  if (/sales|copywriting|entrepreneur|business/.test(text)) return "Entrepreneurship";
  if (/\bai\b|artificial intelligence|chatgpt|machine learning|prompt|agent/.test(text)) return "Artificial Intelligence";
  if (/code|javascript|python|react|web|app|software|database|sql|cloud|devops/.test(text)) return "Software Engineering";
  if (/cyber|hack|security|network/.test(text)) return "Cybersecurity";
  if (/market|ads|seo|marketing|traffic/.test(text)) return "Digital Marketing";
  if (/shopify|amazon|ecommerce|drop/.test(text)) return "E-commerce Business";
  if (/design|figma|ui|ux|graphic/.test(text)) return "Graphic Design";
  if (/video|premiere|after effects|youtube|creator/.test(text)) return "Content Creation";
  if (/finance|stock|forex|accounting|money|invest/.test(text)) return "Finance";
  if (/freelance|upwork|client/.test(text)) return "Freelancing";
  return "Productivity";
}

function makeLabel(query, category) {
  const source = sanitizeCourseQuery(query) || category;
  const words = source.split(" ").filter(Boolean);
  if (words.length >= 2) return words.slice(0, 2).map((word) => word[0]).join("").toUpperCase();
  return (words[0] || category).slice(0, 3).toUpperCase();
}

function initialsFromName(name, fallback) {
  const initials = String(name || "")
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .replace(/[^a-z]/gi, "")
    .slice(0, 2)
    .toUpperCase();
  return initials || fallback.slice(0, 2).toUpperCase();
}

function titleCase(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

function formatAIText(value) {
  return cleanText(value, 5000)
    .replace(/[*#`]/g, "")
    .replace(/^\s*(?:[-+]|\u2022|\u25E6|\u2023|\u2043)\s+/gm, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function cleanText(value, maxLength) {
  return String(value || "")
    .replace(/\u0000/g, "")
    .trim()
    .slice(0, maxLength);
}

function sendJSON(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(JSON.stringify(payload));
}

function sendText(res, status, text) {
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(text);
}

function loadEnv(name) {
  if (process.env[name]) return process.env[name];
  const envPath = path.join(root, ".env");
  if (!fs.existsSync(envPath)) return "";
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index === -1) continue;
    const key = trimmed.slice(0, index).trim();
    if (key !== name) continue;
    return trimmed.slice(index + 1).trim().replace(/^["']|["']$/g, "");
  }
  return "";
}
