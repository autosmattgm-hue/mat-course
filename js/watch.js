(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", () => {
    const MAT = window.MAT;
    const stage = MAT.$("#video-stage");
    const embedTarget = MAT.$("#course-video-embed");
    if (!stage || !embedTarget) return;

    const params = new URLSearchParams(window.location.search);
    const requestedCourseId = params.get("course") || MAT.getStored("recent_course", "ai-automation-systems");
    const course = MAT.findCourse(requestedCourseId) || MAT.data.courses[0];
    const video = course.video;
    const progressKey = `watch_progress_${course.id}`;
    const notesKey = `lesson_notes_${course.id}`;

    const title = MAT.$("#watch-title");
    const subtitle = MAT.$("#watch-subtitle");
    const progress = MAT.$("#video-progress");
    const lessonList = MAT.$("#lesson-list");
    const tabPanel = MAT.$("#watch-tab-panel");
    const aiOutput = MAT.$("#watch-ai-output");
    const tabs = MAT.$all("[data-watch-tab]");
    const sourceCard = MAT.$("#video-source-card");
    const progressPill = MAT.$(".progress-pill");
    const assessmentPanel = MAT.$("#assessment-panel");
    const assessmentKey = `course_assessment_${course.id}`;
    let percent = Number(MAT.getStored(progressKey, course.progress || 8));
    let lastWatchAIText = "Ready to explain neural workflow design.";
    let youtubePlayer = null;
    const assessmentLoadingStages = new Set();
    let certificateLoading = false;

    const assessmentStages = {
      quiz: { label: "AI Quiz", count: 5, passScore: 70, next: "test" },
      test: { label: "Skill Test", count: 8, passScore: 75, next: "exam" },
      exam: { label: "Final Exam", count: 12, passScore: 80, next: "certificate" }
    };

    function renderCourseHeader() {
      document.title = `${course.title} | MAT COURSES`;
      title.textContent = course.title;
      subtitle.textContent = `${video.level} by ${video.creator} - ${video.duration}`;
      progressPill.textContent = `${Math.round(percent)}%`;
      sourceCard.innerHTML = `
        <strong>MAT COURSES in-page video</strong>
        <p>This expert lesson plays on this page for ${MAT.escapeHTML(course.title)}. Use this watch page link to return to the exact video: <span>${MAT.escapeHTML(window.location.href)}</span></p>
      `;
    }

    function renderEmbed() {
      const origin = encodeURIComponent(window.location.origin);
      const src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.youtubeId)}?rel=0&playsinline=1&enablejsapi=1&origin=${origin}`;
      embedTarget.innerHTML = `
        <iframe
          id="youtube-course-player"
          title="${MAT.escapeHTML(video.title)}"
          src="${src}"
          loading="lazy"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowfullscreen
          referrerpolicy="strict-origin-when-cross-origin"></iframe>
      `;
      initVideoCompletionTracking();
    }

    function initVideoCompletionTracking() {
      loadYouTubeAPI().then(() => {
        if (!window.YT?.Player || youtubePlayer) return;
        const iframe = MAT.$("#youtube-course-player");
        if (!iframe) return;
        youtubePlayer = new window.YT.Player(iframe, {
          events: {
            onStateChange: (event) => {
              if (event.data === window.YT.PlayerState.ENDED) {
                updateProgress(100);
                renderLessons();
                lastWatchAIText = "Video completed. The AI quiz is now unlocked.";
                aiOutput.textContent = lastWatchAIText;
                if (MAT.isSpeechEnabled()) MAT.speakText(lastWatchAIText);
              }
            }
          }
        });
      }).catch(() => {});
    }

    function loadYouTubeAPI() {
      if (window.YT?.Player) return Promise.resolve();
      if (window.matYouTubeApiPromise) return window.matYouTubeApiPromise;
      window.matYouTubeApiPromise = new Promise((resolve) => {
        const previousReady = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => {
          if (typeof previousReady === "function") previousReady();
          resolve();
        };
        const script = document.createElement("script");
        script.src = "https://www.youtube.com/iframe_api";
        script.async = true;
        script.onerror = resolve;
        document.head.appendChild(script);
        window.setTimeout(resolve, 8000);
      });
      return window.matYouTubeApiPromise;
    }

    function updateProgress(next = percent) {
      percent = Math.max(0, Math.min(100, next));
      progress.style.width = `${percent}%`;
      progressPill.textContent = `${Math.round(percent)}%`;
      MAT.setStored(progressKey, Math.round(percent));
      MAT.setStored("recent_course", course.id);
      renderAssessment();
    }

    function renderLessons() {
      const chapters = video.chapters && video.chapters.length ? video.chapters : MAT.data.lessons.map((lesson) => lesson.title);
      lessonList.innerHTML = chapters.map((chapter, index) => {
        const complete = percent >= ((index + 1) / chapters.length) * 100;
        return `
          <button class="lesson-item ${index === 0 ? "is-active" : ""}" type="button" data-chapter="${index}">
            <strong>${MAT.escapeHTML(chapter)}</strong>
            <span>${complete ? "Completed" : "Ready"} - ${video.duration}</span>
          </button>
        `;
      }).join("");
    }

    const tabContent = {
      notes: () => `
        <label class="sr-only" for="lesson-notes">Lesson notes</label>
        <textarea id="lesson-notes" rows="6" placeholder="Write private notes for ${MAT.escapeHTML(course.title)}..."></textarea>
        <button id="save-notes" class="btn btn-secondary" type="button">Save Notes</button>
        <p class="form-message" role="status"></p>
      `,
      quiz: () => `
        <h2>Checkpoint Quiz</h2>
        <p>Use the full AI assessment panel below. It unlocks a quiz after the video, then a test, then a final exam, and saves your grade.</p>
        <div class="chip-row">
          <button type="button">Finish video</button>
          <button type="button">Pass quiz</button>
          <button type="button">Pass test</button>
          <button type="button">Take final exam</button>
        </div>
      `,
      discussion: () => `
        <h2>Discussion</h2>
        <p>Share a useful insight from ${MAT.escapeHTML(video.creator)} and connect it to a project or business outcome.</p>
        <input type="text" placeholder="Add a thoughtful comment...">
      `,
      files: () => `
        <h2>Downloadable Files</h2>
        <p>MAT COURSES companion resources: course worksheet, implementation checklist, note template, and certificate review prompts.</p>
        <button class="btn btn-secondary" type="button">Download Bundle</button>
      `
    };

    function renderTab(name) {
      tabPanel.innerHTML = (tabContent[name] || tabContent.notes)();
      const notes = MAT.$("#lesson-notes", tabPanel);
      if (notes) {
        notes.value = MAT.getStored(notesKey, "");
        MAT.$("#save-notes", tabPanel).addEventListener("click", () => {
          MAT.setStored(notesKey, notes.value);
          MAT.$(".form-message", tabPanel).textContent = "Notes saved to this device.";
        });
      }
    }

    function getAssessmentState() {
      const fallback = {
        version: 2,
        stage: "quiz",
        questionSets: {},
        results: {},
        lastResult: null,
        certificatePending: false,
        certificate: null
      };
      const stored = MAT.getStored(assessmentKey, fallback);
      return stored?.version === 2 ? stored : fallback;
    }

    function saveAssessmentState(state) {
      MAT.setStored(assessmentKey, state);
    }

    function serializeCourseForAssessment() {
      return {
        id: course.id,
        title: course.title,
        category: course.category,
        certificate: course.certificate,
        instructor: course.instructor,
        keywords: course.keywords || [],
        video: {
          title: video.title,
          creator: video.creator,
          duration: video.duration,
          level: video.level,
          chapters: video.chapters || []
        }
      };
    }

    function getStoredAssessmentQuestions(state, stage) {
      const questions = state.questionSets?.[stage]?.questions;
      return Array.isArray(questions) ? questions : [];
    }

    async function loadAssessmentQuestions(stage) {
      if (assessmentLoadingStages.has(stage)) return;
      assessmentLoadingStages.add(stage);
      renderAssessment();
      try {
        const response = await fetch("/api/ai/assessment", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            task: "questions",
            stage,
            course: serializeCourseForAssessment(),
            user: MAT.getCurrentUser?.() || null
          })
        });
        const result = await response.json();
        if (!response.ok || !Array.isArray(result.questions)) {
          throw new Error(result.error || "AI assessment generation failed.");
        }
        const state = getAssessmentState();
        state.questionSets = {
          ...(state.questionSets || {}),
          [stage]: {
            provider: result.provider || "ai",
            questions: result.questions,
            createdAt: new Date().toISOString()
          }
        };
        state.assessmentError = "";
        saveAssessmentState(state);
      } catch (error) {
        const state = getAssessmentState();
        state.assessmentError = "MAT AI could not create the assessment right now. Try again in a moment.";
        saveAssessmentState(state);
      } finally {
        assessmentLoadingStages.delete(stage);
        renderAssessment();
      }
    }

    async function requestAICertificate(results) {
      if (certificateLoading) return;
      certificateLoading = true;
      try {
        const response = await fetch("/api/ai/assessment", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            task: "certificate",
            course: serializeCourseForAssessment(),
            user: MAT.getCurrentUser?.() || null,
            results
          })
        });
        const result = await response.json();
        if (!response.ok || !result.certificate) {
          throw new Error(result.error || "AI certificate generation failed.");
        }
        const state = getAssessmentState();
        state.certificate = createCertificate(result.certificate, results);
        state.certificatePending = false;
        state.stage = "certificate";
        saveAssessmentState(state);
      } catch (error) {
        const state = getAssessmentState();
        state.certificatePending = false;
        state.assessmentError = "MAT AI could not create the certificate right now. Retake or retry after a moment.";
        saveAssessmentState(state);
      } finally {
        certificateLoading = false;
        renderAssessment();
      }
    }

    function isWebDevelopmentCourse() {
      const text = [
        course.title,
        course.category,
        course.certificate,
        course.video?.title,
        ...(course.keywords || [])
      ].join(" ").toLowerCase();
      return /web development|full stack|frontend|front end|backend|back end|javascript|react|html|css|wordpress|node|api|django|laravel|website/.test(text);
    }

    function renderAssessment() {
      if (!assessmentPanel) return;
      const state = getAssessmentState();
      if (percent < 100) {
        assessmentPanel.innerHTML = `
          <div class="assessment-head">
            <div>
              <p class="eyebrow">AI assessment path</p>
              <h2 id="assessment-title">Quiz, test, exam, certificate</h2>
            </div>
            <span class="badge">Locked until video complete</span>
          </div>
          <div class="assessment-steps" aria-label="Assessment stages">
            ${renderStageSteps("locked")}
          </div>
          ${renderFreeCodeCampPanel()}
          <p>Finish the video first. When progress reaches 100%, MAT AI unlocks the real quiz stage, then the test, then the final exam.</p>
        `;
        return;
      }

      if (state.certificate) {
        assessmentPanel.innerHTML = `
          <div class="assessment-head">
            <div>
              <p class="eyebrow">Certified completion</p>
              <h2 id="assessment-title">Certificate earned</h2>
            </div>
            <span class="badge">${MAT.escapeHTML(state.certificate.gradeLabel)}</span>
          </div>
          <div class="assessment-steps" aria-label="Assessment stages">
            ${renderStageSteps("certificate")}
          </div>
          ${renderCertificate(state.certificate)}
          ${renderFreeCodeCampPanel()}
        `;
        bindCertificateActions();
        return;
      }

      if (state.certificatePending) {
        assessmentPanel.innerHTML = `
          <div class="assessment-head">
            <div>
              <p class="eyebrow">AI certificate</p>
              <h2 id="assessment-title">Creating certificate</h2>
            </div>
            <span class="badge">MAT AI working</span>
          </div>
          <div class="assessment-steps" aria-label="Assessment stages">
            ${renderStageSteps("certificate")}
          </div>
          <div class="assessment-loading">
            <strong>MAT AI is creating your certificate from your quiz, test, exam score, and this course video.</strong>
            <p>This usually takes a few seconds.</p>
          </div>
        `;
        return;
      }

      const stage = state.stage && assessmentStages[state.stage] ? state.stage : "quiz";
      const config = assessmentStages[stage];
      const questions = getStoredAssessmentQuestions(state, stage);
      if (!questions.length) {
        if (!assessmentLoadingStages.has(stage)) {
          window.setTimeout(() => loadAssessmentQuestions(stage), 0);
        }
        assessmentPanel.innerHTML = `
          <div class="assessment-head">
            <div>
              <p class="eyebrow">AI assessment path</p>
              <h2 id="assessment-title">${MAT.escapeHTML(config.label)}</h2>
            </div>
            <span class="badge">Generating with MAT AI</span>
          </div>
          <div class="assessment-steps" aria-label="Assessment stages">
            ${renderStageSteps(stage)}
          </div>
          <div class="assessment-loading">
            <strong>MAT AI is creating real ${MAT.escapeHTML(config.label.toLowerCase())} questions for this exact course video.</strong>
            <p>The questions are based on the course title, video title, creator, keywords, and chapter outline.</p>
            ${state.assessmentError ? `<p class="form-message">${MAT.escapeHTML(state.assessmentError)}</p>` : ""}
          </div>
          ${renderFreeCodeCampPanel()}
        `;
        return;
      }
      const lastResult = state.lastResult ? renderResultSummary(state.lastResult) : "";
      assessmentPanel.innerHTML = `
        <div class="assessment-head">
          <div>
            <p class="eyebrow">AI assessment path</p>
            <h2 id="assessment-title">${MAT.escapeHTML(config.label)}</h2>
          </div>
          <span class="badge">Pass mark ${config.passScore}%</span>
        </div>
        <div class="assessment-steps" aria-label="Assessment stages">
          ${renderStageSteps(stage)}
        </div>
        ${lastResult}
        <form id="assessment-form" class="assessment-form" data-stage="${stage}" novalidate>
          ${questions.map((question, index) => renderQuestion(question, stage, index)).join("")}
          <button class="btn btn-primary" type="submit">Submit ${MAT.escapeHTML(config.label)}</button>
          <p class="form-message" role="status"></p>
        </form>
        ${renderFreeCodeCampPanel()}
      `;
    }

    function renderStageSteps(activeStage) {
      const stages = [
        ["video", "Video"],
        ["quiz", "Quiz"],
        ["test", "Test"],
        ["exam", "Exam"],
        ["certificate", "Certificate"]
      ];
      return stages.map(([key, label]) => `<span class="${key === activeStage ? "is-active" : ""}">${label}</span>`).join("");
    }

    function renderQuestion(question, stage, index) {
      return `
        <fieldset class="assessment-question">
          <legend>${index + 1}. ${MAT.escapeHTML(question.question)}</legend>
          ${question.options.map((option, optionIndex) => `
            <label>
              <input type="radio" name="assessment-${stage}-${index}" value="${optionIndex}">
              <span>${MAT.escapeHTML(option)}</span>
            </label>
          `).join("")}
        </fieldset>
      `;
    }

    async function submitAssessment(form) {
      const stage = form.dataset.stage;
      const config = assessmentStages[stage];
      const state = getAssessmentState();
      const questions = getStoredAssessmentQuestions(state, stage);
      if (!questions.length) {
        await loadAssessmentQuestions(stage);
        return;
      }
      const answers = questions.map((_, index) => {
        const selected = form.querySelector(`input[name="assessment-${stage}-${index}"]:checked`);
        return selected ? Number(selected.value) : null;
      });
      const message = MAT.$(".form-message", form);
      if (answers.some((answer) => answer === null)) {
        message.textContent = "Answer every question before submitting.";
        return;
      }

      const correct = answers.filter((answer, index) => answer === questions[index].answer).length;
      const score = Math.round((correct / questions.length) * 100);
      const passed = score >= config.passScore;
      const result = {
        stage,
        label: config.label,
        score,
        correct,
        total: questions.length,
        passed,
        completedAt: new Date().toISOString(),
        review: questions.map((question, index) => ({
          question: question.question,
          selected: question.options[answers[index]],
          correct: question.options[question.answer],
          explanation: question.explanation,
          passed: answers[index] === question.answer
        }))
      };

      state.results = { ...(state.results || {}), [stage]: result };
      state.lastResult = result;
      state.assessmentError = "";

      if (passed && config.next === "certificate") {
        state.certificate = null;
        state.certificatePending = true;
        state.stage = "certificate";
        saveAssessmentState(state);
        renderAssessment();
        await requestAICertificate(state.results);
        return;
      } else if (passed) {
        state.stage = config.next;
      } else {
        state.stage = stage;
      }

      saveAssessmentState(state);
      lastWatchAIText = passed
        ? `${config.label} passed with ${score} percent. Continue to the next stage.`
        : `${config.label} scored ${score} percent. Review the corrections and retake this stage.`;
      aiOutput.textContent = lastWatchAIText;
      if (MAT.isSpeechEnabled()) MAT.speakText(lastWatchAIText);
      renderAssessment();
    }

    function renderResultSummary(result) {
      return `
        <div class="assessment-result ${result.passed ? "is-passed" : "is-failed"}">
          <strong>${MAT.escapeHTML(result.label)} result: ${result.score}%</strong>
          <p>${result.correct} of ${result.total} correct. ${result.passed ? "Passed. The next stage is unlocked." : "Not passed yet. Review and retake this stage."}</p>
          <details>
            <summary>Review answers</summary>
            <div class="assessment-review">
              ${result.review.map((item) => `
                <article>
                  <strong>${item.passed ? "Correct" : "Correction needed"}</strong>
                  <p>${MAT.escapeHTML(item.question)}</p>
                  <span>Your answer: ${MAT.escapeHTML(item.selected)}</span>
                  <span>Correct answer: ${MAT.escapeHTML(item.correct)}</span>
                  <small>${MAT.escapeHTML(item.explanation)}</small>
                </article>
              `).join("")}
            </div>
          </details>
        </div>
      `;
    }

    function createCertificate(aiCertificate, results) {
      const user = MAT.getCurrentUser?.();
      const scores = ["quiz", "test", "exam"]
        .map((stage) => results?.[stage]?.score)
        .filter((score) => Number.isFinite(score));
      const examScore = Number(results?.exam?.score || 0);
      const average = scores.length ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length) : examScore;
      return {
        id: `MAT-${course.id.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10)}-${Date.now().toString(36).toUpperCase()}`,
        learner: aiCertificate.learner || user?.name || user?.email || "MAT Learner",
        course: aiCertificate.course || course.title,
        credentialTitle: aiCertificate.credentialTitle || course.certificate || `${course.title} Certificate`,
        instructor: video.creator,
        examScore,
        average,
        gradeLabel: gradeLabel(average),
        summary: aiCertificate.summary || `This learner completed the video and passed the AI-generated quiz, test, and final exam for ${course.title}.`,
        skills: Array.isArray(aiCertificate.skills) ? aiCertificate.skills : [],
        verificationNote: aiCertificate.verificationNote || "Generated by MAT AI from this course assessment result.",
        issuedAt: new Date().toISOString()
      };
    }

    function gradeLabel(score) {
      if (score >= 95) return "Distinction A+";
      if (score >= 90) return "Excellent A";
      if (score >= 85) return "Strong B+";
      return "Passed B";
    }

    function renderCertificate(certificate) {
      return `
        <article id="course-certificate" class="course-certificate">
          <span>MAT COURSES Certificate</span>
          <h3>${MAT.escapeHTML(certificate.credentialTitle || certificate.course)}</h3>
          <p>${MAT.escapeHTML(certificate.summary || `This confirms that ${certificate.learner} completed the video, passed the AI quiz, passed the skill test, and passed the final exam.`)}</p>
          <div class="certificate-grid">
            <div><strong>${certificate.examScore}%</strong><small>Final exam</small></div>
            <div><strong>${certificate.average}%</strong><small>Average grade</small></div>
            <div><strong>${MAT.escapeHTML(certificate.gradeLabel)}</strong><small>Grade</small></div>
          </div>
          ${certificate.skills?.length ? `<div class="certificate-skills">${certificate.skills.map((skill) => `<span>${MAT.escapeHTML(skill)}</span>`).join("")}</div>` : ""}
          <footer>
            <span>ID: ${MAT.escapeHTML(certificate.id)}</span>
            <span>Issued: ${new Date(certificate.issuedAt).toLocaleDateString()}</span>
          </footer>
          <small>${MAT.escapeHTML(certificate.verificationNote || "")}</small>
        </article>
        <div class="certificate-actions">
          <button id="print-certificate" class="btn btn-primary" type="button">Print Certificate</button>
          <button id="reset-assessment" class="btn btn-secondary" type="button">Retake Assessment</button>
        </div>
      `;
    }

    function renderFreeCodeCampPanel() {
      if (!isWebDevelopmentCourse()) return "";
      return `
        <aside class="freecodecamp-panel">
          <h3>Continue with freeCodeCamp</h3>
          <p>After this web development video, continue practicing on freeCodeCamp. You can build projects there and earn freeCodeCamp's own certificates directly on their website.</p>
          <div class="freecodecamp-links">
            <a class="btn btn-secondary" href="https://www.freecodecamp.org/learn/2022/responsive-web-design/" target="_blank" rel="noopener noreferrer">Responsive Web Design</a>
            <a class="btn btn-secondary" href="https://www.freecodecamp.org/learn/javascript-algorithms-and-data-structures-v8/" target="_blank" rel="noopener noreferrer">JavaScript</a>
            <a class="btn btn-secondary" href="https://www.freecodecamp.org/learn/front-end-development-libraries/" target="_blank" rel="noopener noreferrer">Frontend Libraries</a>
            <a class="btn btn-secondary" href="https://www.freecodecamp.org/learn/back-end-development-and-apis/" target="_blank" rel="noopener noreferrer">Backend APIs</a>
          </div>
        </aside>
      `;
    }

    function bindCertificateActions() {
      MAT.$("#print-certificate", assessmentPanel)?.addEventListener("click", () => window.print());
      MAT.$("#reset-assessment", assessmentPanel)?.addEventListener("click", () => {
        MAT.setStored(assessmentKey, {
          version: 2,
          stage: "quiz",
          questionSets: {},
          results: {},
          lastResult: null,
          certificatePending: false,
          certificate: null
        });
        renderAssessment();
      });
    }

    MAT.$("#mark-watched")?.addEventListener("click", () => {
      updateProgress(100);
      renderLessons();
    });

    MAT.$("#save-video-progress")?.addEventListener("click", () => {
      updateProgress(Math.max(percent, percent + 12));
      renderLessons();
    });

    lessonList.addEventListener("click", (event) => {
      const item = event.target.closest(".lesson-item");
      if (!item) return;
      MAT.$all(".lesson-item", lessonList).forEach((lesson) => lesson.classList.toggle("is-active", lesson === item));
      const chapterIndex = Number(item.dataset.chapter || 0);
      const chapters = video.chapters.length || 1;
      updateProgress(Math.max(percent, (chapterIndex / chapters) * 100));
    });

    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        tabs.forEach((item) => item.classList.toggle("is-active", item === tab));
        renderTab(tab.dataset.watchTab);
      });
    });

    assessmentPanel?.addEventListener("submit", async (event) => {
      const form = event.target.closest("#assessment-form");
      if (!form) return;
      event.preventDefault();
      await submitAssessment(form);
    });

    MAT.$("#explain-lesson")?.addEventListener("click", async () => {
      aiOutput.textContent = "MAT AI is analyzing this lesson context...";
      const response = await MAT.requestAIResponse(`Explain ${course.title} by ${video.creator} like a mentor. Include one practice action.`, {
        mode: "coach",
        course: course.title
      });
      lastWatchAIText = response.text;
      aiOutput.textContent = response.text;
      if (MAT.isSpeechEnabled()) MAT.speakText(response.text);
    });
    MAT.$("#generate-quiz")?.addEventListener("click", async () => {
      aiOutput.textContent = "MAT AI is generating a lesson quiz...";
      const response = await MAT.requestAIResponse(`Generate a concise quiz for ${course.title}. Include answers after the questions.`, {
        mode: "quiz",
        course: course.title
      });
      lastWatchAIText = response.text;
      aiOutput.textContent = response.text;
      if (MAT.isSpeechEnabled()) MAT.speakText(response.text);
    });
    MAT.$("#speak-watch-ai")?.addEventListener("click", () => {
      MAT.speakText(lastWatchAIText || aiOutput.textContent);
    });
    MAT.$("#stop-watch-ai")?.addEventListener("click", () => {
      MAT.stopSpeech();
    });

    renderCourseHeader();
    renderEmbed();
    renderLessons();
    renderTab("notes");
    updateProgress(percent);
    renderAssessment();
  });
})();
