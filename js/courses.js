(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", () => {
    const MAT = window.MAT;
    const grid = MAT.$("#course-grid");
    if (!grid) return;

    const search = MAT.$("#course-search");
    const sort = MAT.$("#course-sort");
    const filter = MAT.$("#category-filter");
    const coursesListMenu = MAT.$("#courses-list-menu");
    const activeCategoryLabel = MAT.$("#active-course-category");
    const meta = MAT.$("#course-results-meta");
    const empty = MAT.$("#course-empty");
    let activeCategory = "All";
    let renderToken = 0;
    const externalCache = new Map();

    filter.innerHTML = MAT.data.categories.map((category) => `
      <button type="button" class="${category === "All" ? "is-active" : ""}" data-category="${MAT.escapeHTML(category)}">${MAT.escapeHTML(category)}</button>
    `).join("");

    function normalize(value) {
      return String(value || "")
        .toLowerCase()
        .replace(/[^a-z0-9+#.]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    }

    function courseSearchText(course) {
      return normalize([
        course.title,
        course.category,
        course.instructor,
        course.level,
        course.certificate,
        course.video?.title,
        course.video?.creator,
        course.video?.chapters?.join(" "),
        course.keywords?.join(" ")
      ].filter(Boolean).join(" "));
    }

    function distance(a, b) {
      if (a === b) return 0;
      if (!a.length) return b.length;
      if (!b.length) return a.length;
      const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
      const current = Array(b.length + 1);
      for (let i = 1; i <= a.length; i += 1) {
        current[0] = i;
        for (let j = 1; j <= b.length; j += 1) {
          const cost = a[i - 1] === b[j - 1] ? 0 : 1;
          current[j] = Math.min(
            current[j - 1] + 1,
            previous[j] + 1,
            previous[j - 1] + cost
          );
        }
        for (let j = 0; j <= b.length; j += 1) previous[j] = current[j];
      }
      return previous[b.length];
    }

    function scoreCourse(course, query) {
      const normalizedQuery = normalize(query);
      const text = courseSearchText(course);
      if (!normalizedQuery) {
        return activeCategory === "All" || course.category === activeCategory ? 1 : 0;
      }

      const tokens = normalizedQuery.split(" ").filter((token) => token.length > 1);
      const words = text.split(" ");
      let score = 0;
      if (text.includes(normalizedQuery)) score += 120;
      if (text.replace(/\s+/g, "").includes(normalizedQuery.replace(/\s+/g, ""))) score += 40;

      tokens.forEach((token) => {
        if (text.includes(token)) score += 14;
        if (normalize(course.title).includes(token)) score += 16;
        if (normalize(course.category).includes(token)) score += 10;
        if (normalize(course.video?.title).includes(token)) score += 8;
        if (words.some((word) => word.length > 3 && token.length > 3 && distance(word, token) <= 2)) {
          score += 8;
        }
      });

      if (activeCategory !== "All" && course.category === activeCategory) score += 6;
      return score;
    }

    function compareBySort(a, b, sortValue) {
      if (sortValue === "rating") return b.rating - a.rating;
      if (sortValue === "students") return b.students - a.students;
      if (sortValue === "price-low") return a.price - b.price;
      return b.score - a.score;
    }

    function shouldUseExtendedSearch(query) {
      return normalize(query).length >= 3 && window.location.protocol !== "file:";
    }

    async function fetchExtendedCourses(query) {
      const key = normalize(query);
      if (!key) return [];
      if (externalCache.has(key)) return externalCache.get(key);
      const response = await fetch(`/api/courses/search?q=${encodeURIComponent(query)}`, {
        headers: { Accept: "application/json" }
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Extended search failed");
      }
      const courses = Array.isArray(result.courses) ? result.courses : [];
      externalCache.set(key, courses);
      MAT.rememberExternalCourses(courses);
      return courses;
    }

    function uniqueCourses(courses) {
      const seen = new Set();
      return courses.filter((course) => {
        const key = course.video?.youtubeId || course.id;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }

    function filterByCategory(courses) {
      if (activeCategory === "All") return courses;
      return courses.filter((course) => course.category === activeCategory);
    }

    function syncCoursesListLabel() {
      if (activeCategoryLabel) activeCategoryLabel.textContent = activeCategory;
    }

    function paint(courses, message) {
      grid.innerHTML = courses.map((course) => MAT.createCourseCard(course)).join("");
      empty.hidden = courses.length > 0;
      meta.textContent = message || `${courses.length} course${courses.length === 1 ? "" : "s"} found`;
      MAT.initReveal();
    }

    async function render() {
      const token = ++renderToken;
      const query = search.value.trim();
      const scored = MAT.data.courses
        .map((course) => ({ course, rank: scoreCourse(course, query) }))
        .filter((item) => item.rank > 0);
      let courses;

      const sortValue = sort.value;
      courses = scored
        .sort((a, b) => query ? b.rank - a.rank || compareBySort(a.course, b.course, sortValue) : compareBySort(a.course, b.course, sortValue))
        .map((item) => item.course);

      courses = filterByCategory(courses);
      const shouldSearchOnline = shouldUseExtendedSearch(query);
      const initialMessage = shouldSearchOnline
        ? `${courses.length} catalog course${courses.length === 1 ? "" : "s"} found. Searching extended full-course library...`
        : `${courses.length} course${courses.length === 1 ? "" : "s"} found`;
      paint(courses, initialMessage);

      if (!shouldSearchOnline) return;

      try {
        const external = filterByCategory(await fetchExtendedCourses(query));
        if (token !== renderToken) return;
        const merged = uniqueCourses([...courses, ...external]);
        if (!merged.length) {
          const fallback = MAT.data.courses
            .slice()
            .sort((a, b) => compareBySort(a, b, "recommended"))
            .slice(0, 12);
          paint(fallback, `No exact match for "${query}". Showing the closest real full courses.`);
          return;
        }
        const externalCount = uniqueCourses(external).length;
        paint(
          merged,
          `${merged.length} course${merged.length === 1 ? "" : "s"} found, including ${externalCount} extended full-course result${externalCount === 1 ? "" : "s"}.`
        );
      } catch (error) {
        if (token !== renderToken) return;
        if (!courses.length) {
          const fallback = MAT.data.courses
            .slice()
            .sort((a, b) => compareBySort(a, b, "recommended"))
            .slice(0, 12);
          paint(fallback, "Extended search is unavailable right now. Showing recommended catalog courses.");
          return;
        }
        paint(courses, "Showing catalog matches. Extended search is temporarily unavailable.");
      }
    }

    filter.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button) return;
      activeCategory = button.dataset.category;
      MAT.$all("button", filter).forEach((item) => item.classList.toggle("is-active", item === button));
      syncCoursesListLabel();
      if (coursesListMenu && window.matchMedia("(max-width: 760px)").matches) {
        coursesListMenu.open = false;
      }
      render();
    });

    let searchTimer = 0;
    search.addEventListener("input", () => {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(render, 360);
    });
    sort.addEventListener("change", render);
    syncCoursesListLabel();
    render();
  });
})();
