(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", () => {
    const MAT = window.MAT;
    const courseGrid = MAT.$("#dashboard-courses");
    const achievementList = MAT.$("#achievement-list");
    if (!courseGrid) return;

    const saved = MAT.getSavedCourseIds();
    const enrolled = MAT.data.courses
      .filter((course) => saved.includes(course.id) || course.progress > 0)
      .slice(0, 8);
    const fallback = MAT.data.courses.slice(0, 8);
    courseGrid.innerHTML = (enrolled.length ? enrolled : fallback)
      .map((course) => MAT.createCourseCard(course, true))
      .join("");

    if (achievementList) {
      achievementList.innerHTML = MAT.data.achievements.map((item) => `
        <article>
          <strong>${MAT.escapeHTML(item.name)}</strong>
          <span class="badge">${MAT.escapeHTML(item.value)}</span>
        </article>
      `).join("");
    }

    MAT.initReveal();
  });
})();
