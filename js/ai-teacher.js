(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", () => {
    const MAT = window.MAT;
    const messages = MAT.$("#ai-page-messages");
    const form = MAT.$("#ai-page-form");
    const input = MAT.$("#ai-page-input");
    const suggestions = MAT.$("#ai-suggestions");
    const clear = MAT.$("#clear-ai-history");
    const voiceToggle = MAT.$("#voice-toggle");
    const speakLast = MAT.$("#speak-last");
    const stopVoice = MAT.$("#stop-voice");
    const whiteboard = MAT.$("#whiteboard-surface");
    const whiteboardContent = MAT.$("#whiteboard-content");
    const whiteboardStatus = MAT.$("#whiteboard-status");
    const writeLastBoard = MAT.$("#write-last-board");
    const speakBoard = MAT.$("#speak-board");
    const clearBoard = MAT.$("#clear-board");
    const modeButtons = MAT.$all("[data-ai-mode]");
    const quickPromptButtons = MAT.$all(".quick-prompts button");
    const statusMode = MAT.$(".ai-status-panel p");
    if (!messages || !form) return;

    let activeMode = MAT.getStored("ai_teacher_mode", "coach");
    let lastAIText = "";
    let writeTimer = null;
    const historyKey = "ai_teacher_history";
    const boardKey = "ai_whiteboard_text";
    const checkpointKey = "ai_teacher_checkpoint";

    if (MAT.isSpeechSupported() && MAT.getStored("voice_enabled", null) === null) {
      MAT.setSpeechEnabled(true);
    }

    const modeConfig = {
      coach: {
        label: "Study Coach",
        placeholder: "Ask for a clear lesson, checkpoint questions, or a study strategy...",
        instruction: "Use direct teaching, coaching, checkpoint questions, motivation, and practical next steps. Help the learner understand, practice, and apply.",
        suggestions: ["Teach this from zero to confident", "Ask me checkpoint questions", "Create a challenge mode task"],
        quick: ["Explain my topic clearly", "Check my understanding", "Give me a practice task"]
      },
      quiz: {
        label: "Quiz Generator",
        placeholder: "Ask for a quiz, answer key, or grading on any topic...",
        instruction: "Create quizzes with clear questions, correct answers, short explanations, and grading. Ask one question at a time when the learner is practicing.",
        suggestions: ["Generate 5 exam questions with answers", "Make one scenario question", "Grade my answer professionally"],
        quick: ["Quiz me now", "Give me answers after", "Mark my response"]
      },
      flashcards: {
        label: "Flashcards",
        placeholder: "Ask for flashcards, key terms, or spaced repetition review...",
        instruction: "Create compact flashcards with front, back, examples, common mistakes, and spaced review timing. Focus on recall.",
        suggestions: ["Create 10 flashcards with answers", "Make a spaced review plan", "Summarize key terms simply"],
        quick: ["Create flashcards", "Review weak terms", "Make memory hooks"]
      },
      planner: {
        label: "Learning Planner",
        placeholder: "Ask for a weekly plan, course roadmap, or daily study schedule...",
        instruction: "Build realistic plans with daily actions, time estimates, milestones, project outputs, review days, and accountability checkpoints.",
        suggestions: ["Build a 30-day learning path", "Prioritize my next course", "Plan around my schedule"],
        quick: ["Make a 7-day plan", "Prioritize my skills", "Build a roadmap"]
      },
      coding: {
        label: "Coding Teacher",
        placeholder: "Paste code or ask for architecture, debugging, security, or deployment help...",
        instruction: "Teach coding with production thinking. Explain requirements, algorithm, code structure, edge cases, security, tests, and deployment safety.",
        suggestions: ["Solve this coding problem step by step", "Explain API security professionally", "Design a SaaS backend"],
        quick: ["Debug my code", "Explain architecture", "Give a coding challenge"]
      },
      business: {
        label: "Business Mentor",
        placeholder: "Ask how to turn a skill into an offer, price it, and sell it...",
        instruction: "Teach business with customer, problem, offer, pricing, proof, funnel, delivery, retention, and revenue thinking.",
        suggestions: ["Turn this skill into an offer", "Create a pricing strategy", "Map my sales funnel"],
        quick: ["Create an offer", "Price my service", "Map a funnel"]
      },
      math: {
        label: "Math Tutor",
        placeholder: "Type a math problem and I will solve it step by step...",
        instruction: "Solve math with known values, unknown value, formula, substitution, calculation, verification, and a similar practice problem.",
        suggestions: ["Solve this step by step", "Generate practice problems with answers", "Explain the formula simply"],
        quick: ["Solve my equation", "Explain the formula", "Give practice problems"]
      },
      trading: {
        label: "Trading Mentor",
        placeholder: "Ask about risk, position sizing, journaling, or trade review...",
        instruction: "Teach trading with risk-first discipline. Focus on position size, invalidation, journaling, psychology, review, and no guaranteed outcomes.",
        suggestions: ["Review my risk plan", "Create a trade journal", "Explain position sizing"],
        quick: ["Review my risk", "Explain position sizing", "Build a journal"]
      },
      socratic: {
        label: "Socratic Coach",
        placeholder: "Tell me the topic and I will guide you with smart questions...",
        instruction: "Use Socratic teaching. Ask one focused question at a time, wait for the learner answer, grade it, reveal gaps, and guide them to the concept.",
        suggestions: ["Teach me by asking questions", "Find my weak understanding", "Guide me without giving the answer first"],
        quick: ["Question me", "Find my gaps", "Guide me slowly"]
      },
      exam: {
        label: "Exam Prep",
        placeholder: "Ask for exam questions, timed practice, grading, or corrections...",
        instruction: "Run exam practice. Ask exam-style questions, grade answers, explain the marking logic, give answer keys, and track weak areas.",
        suggestions: ["Run an exam practice session", "Ask timed exam questions", "Mark my answer with feedback"],
        quick: ["Start exam drill", "Ask one question", "Mark my answer"]
      },
      homework: {
        label: "Homework Solver",
        placeholder: "Paste your homework question and your attempt...",
        instruction: "Help with homework by explaining, checking the learner attempt, showing steps, correcting mistakes, and teaching the method without hiding the reasoning.",
        suggestions: ["Help me solve my homework", "Check my working step by step", "Explain the mistake in my answer"],
        quick: ["Check my work", "Solve step by step", "Explain my mistake"]
      },
      interview: {
        label: "Interview Prep",
        placeholder: "Ask for a mock interview, answer grading, or model answer...",
        instruction: "Run interview prep. Ask realistic interview questions, grade answers, improve structure, give model answers, and continue with follow-up questions.",
        suggestions: ["Run a mock interview", "Ask technical interview questions", "Grade my interview answer"],
        quick: ["Mock interview me", "Grade my answer", "Give a model answer"]
      }
    };

    if (!modeConfig[activeMode]) {
      activeMode = "coach";
      MAT.setStored("ai_teacher_mode", activeMode);
    }

    function getMode() {
      return modeConfig[activeMode] || modeConfig.coach;
    }

    function renderSuggestions() {
      suggestions.innerHTML = getMode().suggestions.map((text) => `
        <button class="suggestion-card" type="button" data-prompt="${MAT.escapeHTML(text)}">
          <strong>${MAT.escapeHTML(text)}</strong>
          <span aria-hidden="true">Open</span>
        </button>
      `).join("");
    }

    function syncModeUI() {
      const mode = getMode();
      modeButtons.forEach((button) => {
        const active = button.dataset.aiMode === activeMode;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-pressed", String(active));
        button.type = "button";
      });
      if (input) input.placeholder = mode.placeholder;
      if (statusMode) statusMode.textContent = `Online | ${mode.label} mode`;
      quickPromptButtons.forEach((button, index) => {
        const text = mode.quick[index] || mode.suggestions[index] || mode.label;
        button.textContent = text;
        button.dataset.prompt = text;
      });
      renderSuggestions();
    }

    function renderHistory() {
      const history = MAT.getStored(historyKey, [
        { role: "ai", text: "Welcome to the AI lesson room. Choose a study mode or ask me for help with any MAT COURSES topic. When I ask a checkpoint question, answer in the chat and I will mark it as correct, partly correct, or incorrect before we continue." }
      ]);
      messages.innerHTML = history.map((item) => `<div class="message ${item.role}">${MAT.escapeHTML(item.text)}</div>`).join("");
      const aiMessages = history.filter((item) => item.role === "ai");
      lastAIText = aiMessages.length ? aiMessages[aiMessages.length - 1].text : "";
      messages.scrollTop = messages.scrollHeight;
      updateVoiceUI();
    }

    function renderBoard() {
      if (!whiteboardContent) return;
      const savedBoard = MAT.getStored(boardKey, "");
      if (savedBoard) {
        whiteboardContent.textContent = savedBoard;
      }
      updateBoardStatus(savedBoard ? "Board restored" : "Ready to teach");
    }

    function addMessage(role, text) {
      const history = MAT.getStored(historyKey, []);
      history.push({ role, text });
      MAT.setStored(historyKey, history.slice(-40));
      if (role === "ai") lastAIText = text;
      renderHistory();
    }

    function updateVoiceUI() {
      if (!voiceToggle || !speakLast || !stopVoice) return;
      const supported = MAT.isSpeechSupported();
      const enabled = MAT.isSpeechEnabled();
      voiceToggle.textContent = supported ? enabled ? "Voice On" : "Voice Off" : "Voice Unavailable";
      voiceToggle.disabled = !supported;
      speakLast.disabled = !supported || !lastAIText;
      stopVoice.disabled = !supported;
      voiceToggle.setAttribute("aria-pressed", String(enabled));
    }

    function updateBoardStatus(text) {
      if (whiteboardStatus) whiteboardStatus.textContent = text;
    }

    function buildTeachingPrompt(text) {
      const mode = getMode();
      return [
        text,
        "",
        `Active study mode: ${mode.label}.`,
        `Mode behavior: ${mode.instruction}`,
        "Teach this like a world-class professional classroom instructor using a whiteboard.",
        "Be smart, direct, patient, and practical.",
        "If I ask a question, answer it first, then explain why.",
        "If I ask you to solve something, solve it step by step and verify the answer.",
        "If I need practice, ask questions and include an answer key.",
        "Use plain professional text only.",
        "Use clean labeled sections such as Direct Answer, Whiteboard Explanation, Worked Solution, Practice, Answer Key, Next Step, and Checkpoint Question.",
        "Do not use Markdown symbols, asterisks, hash symbols, or decorative bullets."
      ].join("\n");
    }

    function buildAnswerEvaluationPrompt(answer, checkpoint, previousLesson) {
      const mode = getMode();
      return [
        "The learner is answering the last checkpoint or practice question you asked.",
        `Active study mode: ${mode.label}.`,
        `Mode behavior: ${mode.instruction}`,
        "",
        "Last checkpoint question:",
        checkpoint,
        "",
        "Learner answer:",
        answer,
        "",
        "Relevant previous lesson:",
        previousLesson || "No previous lesson available.",
        "",
        "Evaluate the learner answer as Correct, Partly Correct, or Incorrect.",
        "First state the result clearly.",
        "Then explain why in simple professional language.",
        "If the answer is wrong or incomplete, give the corrected answer and show the reasoning.",
        "Then continue teaching with the next small step.",
        "Ask one new checkpoint question at the end.",
        "Use these clean section labels: Result, Feedback, Correct Reasoning, Next Step, Checkpoint Question.",
        "Do not use Markdown symbols, asterisks, hash symbols, or decorative bullets."
      ].join("\n");
    }

    function extractCheckpointQuestion(text) {
      const value = MAT.formatAIText(text);
      const checkpointSection = value.match(/Checkpoint Question\s*\n([\s\S]*?)(?:\n\n[A-Z][A-Za-z ]+\n|$)/i);
      if (checkpointSection) {
        const question = checkpointSection[1].split("\n").map((line) => line.trim()).filter(Boolean).find((line) => line.includes("?"));
        if (question) return question;
      }
      const lines = value.split("\n").map((line) => line.trim()).filter(Boolean).reverse();
      return lines.find((line) => line.includes("?")) || "";
    }

    function isLikelyNewTeachingRequest(text) {
      return /^(teach|explain|solve|create|generate|make|build|plan|quiz|summarize|start|change|new topic|help me|what is|what are|how do|how to|why|can you|show me|give me|ask|run|grade|check|review|prioritize|turn|map|find|guide|mock)\b/i.test(text.trim());
    }

    function shouldEvaluateAnswer(text) {
      const checkpoint = MAT.getStored(checkpointKey, "");
      return Boolean(checkpoint && text.trim().length > 0 && !isLikelyNewTeachingRequest(text));
    }

    function rememberCheckpoint(text) {
      const checkpoint = extractCheckpointQuestion(text);
      MAT.setStored(checkpointKey, checkpoint);
      if (checkpoint) {
        updateBoardStatus("Waiting for your answer");
      }
    }

    function writeLessonToBoard(text, shouldSpeak = MAT.isSpeechEnabled()) {
      if (!whiteboardContent) return;
      const lesson = MAT.formatAIText(text);
      window.clearInterval(writeTimer);
      whiteboardContent.textContent = "";
      updateBoardStatus(shouldSpeak ? "Writing and speaking lesson..." : "Writing lesson...");

      if (shouldSpeak) MAT.speakText(lesson, { rate: 0.92 });

      let index = 0;
      const chunkSize = Math.max(2, Math.ceil(lesson.length / 520));
      writeTimer = window.setInterval(() => {
        index = Math.min(lesson.length, index + chunkSize);
        whiteboardContent.textContent = lesson.slice(0, index);
        if (whiteboard) whiteboard.scrollTop = whiteboard.scrollHeight;
        if (index >= lesson.length) {
          window.clearInterval(writeTimer);
          MAT.setStored(boardKey, lesson);
          updateBoardStatus(MAT.getStored(checkpointKey, "") ? "Question ready - answer in chat" : "Lesson written on board");
        }
      }, 22);
    }

    async function ask(text, options = {}) {
      const checkpoint = MAT.getStored(checkpointKey, "");
      const isAnswer = !options.forceNew && shouldEvaluateAnswer(text);
      const prompt = isAnswer
        ? buildAnswerEvaluationPrompt(text, checkpoint, lastAIText)
        : buildTeachingPrompt(text);
      addMessage("user", text);
      const typing = document.createElement("div");
      typing.className = "message ai typing";
      typing.textContent = isAnswer ? "Checking your answer..." : "Building an adaptive AI response...";
      messages.appendChild(typing);
      messages.scrollTop = messages.scrollHeight;
      updateBoardStatus(isAnswer ? "Evaluating learner answer..." : "Preparing whiteboard lesson...");
      const response = await MAT.requestAIResponse(prompt, {
        mode: activeMode,
        history: MAT.getStored(historyKey, [])
      });
      typing.remove();
      addMessage("ai", response.text);
      rememberCheckpoint(response.text);
      writeLessonToBoard(response.text);
    }

    modeButtons.forEach((button) => {
      button.addEventListener("click", () => {
        activeMode = button.dataset.aiMode;
        MAT.setStored("ai_teacher_mode", activeMode);
        MAT.setStored(checkpointKey, "");
        syncModeUI();
        updateBoardStatus(`${getMode().label} mode ready`);
      });
    });

    suggestions.addEventListener("click", (event) => {
      const button = event.target.closest("[data-prompt]");
      if (!button) return;
      ask(button.dataset.prompt, { forceNew: true });
    });

    quickPromptButtons.forEach((button) => {
      button.addEventListener("click", () => ask(button.dataset.prompt, { forceNew: true }));
    });

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      ask(text);
    });

    clear.addEventListener("click", () => {
      MAT.setStored(historyKey, []);
      MAT.setStored(checkpointKey, "");
      MAT.stopSpeech();
      lastAIText = "";
      renderHistory();
    });

    voiceToggle?.addEventListener("click", () => {
      const enabled = MAT.setSpeechEnabled(!MAT.isSpeechEnabled());
      updateVoiceUI();
      if (enabled && lastAIText) MAT.speakText(lastAIText);
    });

    speakLast?.addEventListener("click", () => {
      if (lastAIText) MAT.speakText(lastAIText);
    });

    stopVoice?.addEventListener("click", () => {
      MAT.stopSpeech();
      updateBoardStatus("Voice stopped");
    });

    writeLastBoard?.addEventListener("click", () => {
      if (lastAIText) writeLessonToBoard(lastAIText, MAT.isSpeechEnabled());
    });

    speakBoard?.addEventListener("click", () => {
      const text = whiteboardContent?.textContent || lastAIText;
      if (text) MAT.speakText(text, { rate: 0.92 });
    });

    clearBoard?.addEventListener("click", () => {
      window.clearInterval(writeTimer);
      MAT.stopSpeech();
      MAT.setStored(boardKey, "");
      if (whiteboardContent) {
        whiteboardContent.textContent = "Board cleared. Ask MAT Teacher a new question and the next lesson will be written here.";
      }
      updateBoardStatus("Board cleared");
    });

    syncModeUI();
    renderHistory();
    renderBoard();
    rememberCheckpoint(lastAIText);
  });
})();
