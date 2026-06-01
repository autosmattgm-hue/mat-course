(function () {
  "use strict";

  const data = window.MAT_DATA || {};
  const storagePrefix = "mat_courses_";
  const page = document.body.dataset.page || "home";
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const navItems = [
    ["index.html", "Home", "home"],
    ["courses.html", "Courses", "courses"],
    ["ai-teacher.html", "AI Teacher", "ai-teacher"],
    ["dashboard.html", "Dashboard", "dashboard"],
    ["pricing.html", "Pricing", "pricing"],
    ["about.html", "About", "about"],
    ["contact.html", "Contact", "contact"]
  ];

  const premiumPages = new Set(["courses", "ai-teacher", "dashboard", "watch-course"]);
  const adminOnlyPages = new Set(["admin"]);

  document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    renderNavigation();
    renderFooter();
    initSplash();
    initAccessControl();
    initParticles();
    initReveal();
    initCounters();
    initGlobalActions();
    initAIWidget();
    initHome();
    initPricing();
    initContactForm();
  });

  function $(selector, scope = document) {
    return scope.querySelector(selector);
  }

  function $all(selector, scope = document) {
    return Array.from(scope.querySelectorAll(selector));
  }

  function escapeHTML(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function formatNumber(value) {
    return new Intl.NumberFormat("en", { notation: value > 9999 ? "compact" : "standard" }).format(value);
  }

  function getStored(key, fallback) {
    try {
      const value = localStorage.getItem(storagePrefix + key);
      return value ? JSON.parse(value) : fallback;
    } catch (error) {
      return fallback;
    }
  }

  function setStored(key, value) {
    try {
      localStorage.setItem(storagePrefix + key, JSON.stringify(value));
    } catch (error) {
      // Storage can be unavailable in strict privacy modes. The UI still works without persistence.
    }
  }

  function getCurrentUser() {
    return getStored("current_user", null);
  }

  function setCurrentUser(user) {
    setStored("current_user", user);
  }

  function clearCurrentUser() {
    try {
      localStorage.removeItem(storagePrefix + "current_user");
      localStorage.removeItem(storagePrefix + "admin_session");
    } catch (error) {
      setStored("current_user", null);
      setStored("admin_session", null);
    }
  }

  function isAdmin(user = getCurrentUser()) {
    return Boolean(user && user.role === "admin");
  }

  function hasPaidAccess(user = getCurrentUser()) {
    return Boolean(user && (user.role === "admin" || user.subscription?.status === "active"));
  }

  function canAccessPage(pageKey = page, user = getCurrentUser()) {
    if (adminOnlyPages.has(pageKey)) return isAdmin(user);
    if (premiumPages.has(pageKey)) return hasPaidAccess(user);
    return true;
  }

  function getReturnUrl() {
    return `${window.location.pathname.split("/").pop() || "index.html"}${window.location.search}`;
  }

  function createAdminUser(email = "admin@matcourses.ai") {
    return {
      name: "MAT Admin",
      email,
      role: "admin",
      subscription: {
        plan: "Admin Pass",
        status: "active",
        comped: true
      },
      signedInAt: new Date().toISOString()
    };
  }

  function createLearnerUser({ name = "MAT Learner", email, plan = null } = {}) {
    return {
      name,
      email,
      role: "learner",
      subscription: plan ? {
        plan,
        status: "active",
        comped: false
      } : {
        plan: "Free Preview",
        status: "inactive",
        comped: false
      },
      signedInAt: new Date().toISOString()
    };
  }

  function initTheme() {
    const saved = getStored("theme", null);
    const preferred = window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    document.documentElement.dataset.theme = saved || preferred;
  }

  function renderNavigation() {
    const header = $("#site-header");
    if (!header) return;
    const currentUser = getCurrentUser();
    const visibleItems = isAdmin(currentUser) ? navItems.concat([["admin.html", "Admin", "admin"]]) : navItems;

    const links = visibleItems.map(([href, label, key]) => {
      const current = key === page ? ' aria-current="page"' : "";
      return `<a href="${href}"${current}>${label}</a>`;
    }).join("");

    const userActions = currentUser ? `
      <span class="user-pill">${escapeHTML(currentUser.role === "admin" ? "Admin Access" : currentUser.subscription.status === "active" ? currentUser.subscription.plan : "Free Preview")}</span>
      <button id="logout-button" class="btn btn-secondary" type="button">Logout</button>
    ` : '<a class="btn btn-secondary" href="login.html">Login</a>';

    header.innerHTML = `
      <nav class="nav container" aria-label="Primary navigation">
        <a class="brand" href="index.html" aria-label="MAT COURSES home">
          <span class="brand-mark" aria-hidden="true"><span></span></span>
          <span><strong>MAT COURSES</strong><small>AI Learning OS</small></span>
        </a>
        <div id="nav-links" class="nav-links">${links}</div>
        <div class="nav-actions">
          <button id="theme-toggle" class="icon-button" type="button" aria-label="Toggle theme">TH</button>
          ${userActions}
          <button id="menu-toggle" class="icon-button menu-toggle" type="button" aria-label="Open menu" aria-controls="nav-links" aria-expanded="false"><span class="menu-icon" aria-hidden="true"></span></button>
        </div>
      </nav>
    `;

    const menuToggle = $("#menu-toggle", header);
    const navLinks = $("#nav-links", header);
    menuToggle?.addEventListener("click", () => {
      const open = navLinks.classList.toggle("is-open");
      menuToggle.setAttribute("aria-expanded", String(open));
      menuToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
      document.body.classList.toggle("menu-open", open);
    });

    const themeToggle = $("#theme-toggle", header);
    themeToggle?.addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      setStored("theme", next);
    });

    $("#logout-button", header)?.addEventListener("click", () => {
      clearCurrentUser();
      window.location.href = "index.html";
    });

    const bottom = document.createElement("nav");
    bottom.className = "mobile-bottom-nav";
    bottom.setAttribute("aria-label", "Mobile navigation");
    bottom.innerHTML = [
      ["index.html", "Home", "home"],
      ["courses.html", "Courses", "courses"],
      ["ai-teacher.html", "AI", "ai-teacher"],
      ["dashboard.html", "Dash", "dashboard"],
      ["pricing.html", "Plans", "pricing"]
    ].map(([href, label, key]) => `<a href="${href}"${key === page ? ' aria-current="page"' : ""}>${label}</a>`).join("");
    document.body.appendChild(bottom);
  }

  function renderFooter() {
    const footer = $("#site-footer");
    if (!footer) return;
    const currentUser = getCurrentUser();
    const adminLink = isAdmin(currentUser) ? '<a href="admin.html">Admin</a>' : "";
    footer.innerHTML = `
      <div class="container">
        <div class="footer-grid">
          <div>
            <a class="brand" href="index.html" aria-label="MAT COURSES home">
              <span class="brand-mark" aria-hidden="true"><span></span></span>
              <span><strong>MAT COURSES</strong><small>AI Learning OS</small></span>
            </a>
            <p>Premium AI education for builders, creators, operators, students, and enterprise teams.</p>
          </div>
          <div>
            <h3>Platform</h3>
            <a href="courses.html">Courses</a>
            <a href="ai-teacher.html">AI Teacher</a>
            <a href="watch-course.html">Watch Course</a>
            <a href="dashboard.html">Dashboard</a>
          </div>
          <div>
            <h3>Business</h3>
            <a href="pricing.html">Pricing</a>
            ${adminLink}
            <a href="contact.html">Enterprise</a>
            <a href="signup.html">Start Free</a>
          </div>
          <div>
            <h3>Trust</h3>
            <a href="about.html">About</a>
            <a href="contact.html">Support</a>
            <a href="login.html">Account</a>
            <a href="sitemap.xml">Sitemap</a>
          </div>
        </div>
        <div class="footer-bottom">
          <span>Copyright 2026 MAT COURSES. All rights reserved.</span>
          <span>Built for revenue, retention, automation, and scalable learning.</span>
        </div>
      </div>
    `;
  }

  function initAccessControl() {
    if (canAccessPage()) return;

    setStored("return_to", getReturnUrl());
    const main = $("#main");
    if (!main) return;

    const adminLock = adminOnlyPages.has(page);
    const currentUser = getCurrentUser();
    const title = adminLock ? "Admin access required" : "Premium access required";
    const message = adminLock
      ? "This operator console is reserved for MAT COURSES admins. Paid learners can use courses, AI teacher, watch pages, and dashboards, but cannot access administration tools."
      : "This page is part of the full MAT COURSES platform. Admins have free full access; learners need an active paid plan or an admin-issued free pass to continue.";
    const primaryHref = adminLock ? "admin-login.html" : currentUser ? "pricing.html" : "login.html";
    const primaryLabel = adminLock ? "Admin Login" : currentUser ? "Upgrade Plan" : "Login";
    const secondaryHref = adminLock ? "index.html" : "pricing.html";
    const secondaryLabel = adminLock ? "Back Home" : "View Pricing";

    main.innerHTML = `
      <section class="access-gate section-bleed" aria-labelledby="access-title">
        <div class="container access-gate-card">
          <p class="eyebrow">${adminLock ? "RBAC protected" : "Subscription protected"}</p>
          <h1 id="access-title">${title}</h1>
          <p>${message}</p>
          <div class="access-status-grid" aria-label="Access rules">
            <article><strong>Admin</strong><span>Full site access without payment</span></article>
            <article><strong>Paid or pass learner</strong><span>Courses, AI teacher, videos, dashboard</span></article>
            <article><strong>Free preview user</strong><span>Homepage, pricing, about, contact, auth</span></article>
          </div>
          <div class="hero-actions">
            <a class="btn btn-primary" href="${primaryHref}">${primaryLabel}</a>
            <a class="btn btn-secondary" href="${secondaryHref}">${secondaryLabel}</a>
          </div>
          <p class="security-note">Static prototype note: this gate improves the frontend experience, but real payment and admin security must be enforced by a backend with server-side sessions, RBAC, and verified payment webhooks.</p>
        </div>
      </section>
    `;
  }

  function initSplash() {
    const splash = $("#splash");
    if (!splash) return;
    window.setTimeout(() => splash.classList.add("is-hidden"), reducedMotion ? 50 : 900);
  }

  function initParticles() {
    const canvas = $("#particle-field");
    if (!canvas || reducedMotion) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let particles = [];
    const count = Math.min(90, Math.max(38, Math.round(window.innerWidth / 18)));

    function resize() {
      width = canvas.width = window.innerWidth * window.devicePixelRatio;
      height = canvas.height = window.innerHeight * window.devicePixelRatio;
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.22 * window.devicePixelRatio,
        vy: (Math.random() - 0.5) * 0.22 * window.devicePixelRatio,
        r: (Math.random() * 1.7 + 0.6) * window.devicePixelRatio
      }));
    }

    function draw() {
      ctx.clearRect(0, 0, width, height);
      particles.forEach((particle, index) => {
        particle.x += particle.vx;
        particle.y += particle.vy;
        if (particle.x < 0 || particle.x > width) particle.vx *= -1;
        if (particle.y < 0 || particle.y > height) particle.vy *= -1;

        ctx.beginPath();
        ctx.fillStyle = index % 3 === 0 ? "rgba(50,228,255,0.58)" : index % 3 === 1 ? "rgba(67,242,154,0.46)" : "rgba(255,209,102,0.38)";
        ctx.arc(particle.x, particle.y, particle.r, 0, Math.PI * 2);
        ctx.fill();

        for (let i = index + 1; i < particles.length; i += 1) {
          const other = particles[i];
          const dx = particle.x - other.x;
          const dy = particle.y - other.y;
          const distance = Math.sqrt(dx * dx + dy * dy);
          if (distance < 120 * window.devicePixelRatio) {
            ctx.strokeStyle = `rgba(255,255,255,${0.08 - distance / (1800 * window.devicePixelRatio)})`;
            ctx.lineWidth = 1 * window.devicePixelRatio;
            ctx.beginPath();
            ctx.moveTo(particle.x, particle.y);
            ctx.lineTo(other.x, other.y);
            ctx.stroke();
          }
        }
      });
      requestAnimationFrame(draw);
    }

    resize();
    draw();
    window.addEventListener("resize", resize, { passive: true });
  }

  function initReveal() {
    const items = $all(".reveal");
    if (!items.length) return;
    if (!("IntersectionObserver" in window) || reducedMotion) {
      items.forEach((item) => item.classList.add("is-visible"));
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.18 });
    items.forEach((item) => observer.observe(item));
  }

  function initCounters() {
    const counters = $all("[data-counter]");
    if (!counters.length) return;

    const animate = (element) => {
      const target = Number(element.dataset.counter || 0);
      const duration = reducedMotion ? 1 : 1300;
      const start = performance.now();
      function frame(now) {
        const progress = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        element.textContent = formatNumber(Math.round(target * eased));
        if (progress < 1) requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    };

    if (!("IntersectionObserver" in window)) {
      counters.forEach(animate);
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          animate(entry.target);
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.5 });
    counters.forEach((counter) => observer.observe(counter));
  }

  function initGlobalActions() {
    document.addEventListener("click", (event) => {
      const saveButton = event.target.closest("[data-action='save-course']");
      const shareButton = event.target.closest("[data-action='share-course']");
      const enrollButton = event.target.closest("[data-action='enroll-course']");

      if (saveButton) {
        const id = saveButton.dataset.courseId;
        const saved = toggleSavedCourse(id);
        saveButton.classList.toggle("is-saved", saved);
        saveButton.textContent = saved ? "Saved" : "Save";
      }

      if (shareButton) {
        const course = findCourse(shareButton.dataset.courseId);
        if (course) shareCourse(course);
      }

      if (enrollButton) {
        const course = findCourse(enrollButton.dataset.courseId);
        if (course) {
          if (!hasPaidAccess()) {
            setStored("return_to", `watch-course.html?course=${course.id}`);
            window.location.href = "pricing.html";
            return;
          }
          setStored("recent_course", course.id);
          window.location.href = `watch-course.html?course=${encodeURIComponent(course.id)}`;
        }
      }
    });
  }

  function initHome() {
    if (page !== "home") return;
    renderFeaturedCourses();
    renderActivities();
    renderInstructors();
    renderTestimonials();
    renderFAQ();
    initNewsletter();
  }

  function renderFeaturedCourses() {
    const grid = $("#featured-courses");
    if (!grid) return;
    grid.innerHTML = data.courses.slice(0, 6).map((course) => createCourseCard(course)).join("");
  }

  function renderActivities() {
    const feed = $("#activity-feed");
    if (!feed) return;
    feed.innerHTML = data.activities.map((item) => `
      <article class="activity-item reveal">
        <span aria-hidden="true">${escapeHTML(item.user.charAt(0))}</span>
        <div><strong>${escapeHTML(item.user)} ${escapeHTML(item.text)}</strong><small>${escapeHTML(item.time)}</small></div>
      </article>
    `).join("");
    initReveal();
  }

  function renderInstructors() {
    const grid = $("#instructor-grid");
    if (!grid) return;
    grid.innerHTML = data.instructors.map((instructor) => `
      <article class="instructor-card reveal">
        <div class="avatar" aria-hidden="true">${escapeHTML(instructor.initials)}</div>
        <h3>${escapeHTML(instructor.name)}</h3>
        <p>${escapeHTML(instructor.role)}</p>
        <span class="badge">${escapeHTML(instructor.metric)}</span>
      </article>
    `).join("");
    initReveal();
  }

  function renderTestimonials() {
    const grid = $("#testimonial-grid");
    if (!grid) return;
    grid.innerHTML = data.testimonials.map((item) => `
      <article class="testimonial-card reveal">
        <blockquote>${escapeHTML(item.quote)}</blockquote>
        <strong>${escapeHTML(item.name)}</strong>
        <p>${escapeHTML(item.title)}</p>
      </article>
    `).join("");
    initReveal();
  }

  function renderFAQ() {
    const list = $("#faq-list");
    if (!list) return;
    list.innerHTML = data.faqs.map((item, index) => `
      <article class="faq-item">
        <button type="button" aria-expanded="${index === 0 ? "true" : "false"}">
          <span>${escapeHTML(item.q)}</span><span aria-hidden="true">+</span>
        </button>
        <p ${index === 0 ? "" : "hidden"}>${escapeHTML(item.a)}</p>
      </article>
    `).join("");
    list.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button) return;
      const answer = button.parentElement.querySelector("p");
      const open = button.getAttribute("aria-expanded") === "true";
      button.setAttribute("aria-expanded", String(!open));
      answer.hidden = open;
    });
  }

  function initNewsletter() {
    const form = $("#newsletter-form");
    if (!form) return;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const email = $("#newsletter-email", form);
      const message = $(".form-message", form);
      if (!email.checkValidity()) {
        message.textContent = "Enter a valid email to join the early access list.";
        email.focus();
        return;
      }
      setStored("newsletter_email", email.value);
      message.textContent = "You're on the MAT COURSES early access list.";
      form.reset();
    });
  }

  function initPricing() {
    const grid = $("#pricing-grid");
    if (!grid) return;
    let yearly = false;
    const monthlyButton = $("#monthly-toggle");
    const yearlyButton = $("#yearly-toggle");

    function render() {
      monthlyButton?.classList.toggle("is-active", !yearly);
      yearlyButton?.classList.toggle("is-active", yearly);
      grid.innerHTML = data.pricing.map((plan) => {
        const currentUser = getCurrentUser();
        const price = yearly ? plan.yearly : plan.monthly;
        const suffix = plan.name === "Lifetime Access" ? "" : yearly ? "/mo billed yearly" : "/mo";
        const planSlug = encodeURIComponent(plan.name);
        const href = currentUser ? "#" : `signup.html?plan=${planSlug}&billing=${yearly ? "yearly" : "monthly"}`;
        const action = currentUser ? `data-action="activate-plan" data-plan="${escapeHTML(plan.name)}"` : "";
        const label = isAdmin(currentUser) ? "Included for Admin" : currentUser ? "Activate Plan" : "Choose Plan";
        return `
          <article class="pricing-card ${plan.featured ? "is-featured" : ""}">
            <span class="badge">${escapeHTML(plan.tag)}</span>
            <h2>${escapeHTML(plan.name)}</h2>
            <div class="plan-price"><strong>$${price}</strong><span>${suffix}</span></div>
            <ul>${plan.features.map((feature) => `<li>${escapeHTML(feature)}</li>`).join("")}</ul>
            <a class="btn ${plan.featured ? "btn-primary" : "btn-secondary"}" href="${href}" ${action}>${label}</a>
          </article>
        `;
      }).join("");
    }

    grid.addEventListener("click", (event) => {
      const button = event.target.closest("[data-action='activate-plan']");
      if (!button) return;
      event.preventDefault();
      const user = getCurrentUser();
      if (!user) {
        window.location.href = `signup.html?plan=${encodeURIComponent(button.dataset.plan)}`;
        return;
      }
      if (isAdmin(user)) {
        window.location.href = "admin.html";
        return;
      }
      user.subscription = {
        plan: button.dataset.plan,
        status: "active",
        comped: false,
        activatedAt: new Date().toISOString()
      };
      setCurrentUser(user);
      const paidAccounts = getStored("paid_accounts", {});
      paidAccounts[user.email] = user.subscription.plan;
      setStored("paid_accounts", paidAccounts);
      const returnTo = getStored("return_to", "dashboard.html");
      setStored("return_to", null);
      window.location.href = returnTo || "dashboard.html";
    });

    monthlyButton?.addEventListener("click", () => {
      yearly = false;
      render();
    });
    yearlyButton?.addEventListener("click", () => {
      yearly = true;
      render();
    });
    render();
  }

  function initContactForm() {
    const form = $("#contact-form");
    if (!form) return;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const message = $(".form-message", form);
      if (!form.checkValidity()) {
        message.textContent = "Complete every required field before sending.";
        form.reportValidity();
        return;
      }
      setStored("last_contact", Object.fromEntries(new FormData(form).entries()));
      message.textContent = "Message queued. A MAT COURSES specialist will respond soon.";
      form.reset();
    });
  }

  function createCourseCard(course, compact = false) {
    const saved = getSavedCourseIds().includes(course.id);
    const thumbnail = getCourseThumbnail(course);
    const fallbackThumbnail = getCourseFallbackThumbnail(course);
    const thumbnailAlt = `${course.title} course thumbnail`;
    const artClass = thumbnail ? "course-art has-real-image" : "course-art";
    const thumbnailStyle = thumbnail ? `--course-thumb:url('${escapeHTML(thumbnail)}');` : "";
    const image = thumbnail ? `
          <img src="${escapeHTML(thumbnail)}" data-fallback-src="${escapeHTML(fallbackThumbnail)}" alt="${escapeHTML(thumbnailAlt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="if(this.dataset.fallbackSrc&&this.src!==this.dataset.fallbackSrc){this.src=this.dataset.fallbackSrc;this.dataset.fallbackSrc='';}else{this.closest('.course-art').classList.add('image-failed');this.remove();}">
          <span class="course-art-label">${escapeHTML(course.label)}</span>` : "";
    return `
      <article class="course-card reveal" data-course-card="${escapeHTML(course.id)}">
        <div class="${artClass}" data-label="${escapeHTML(course.label)}" style="--art-a:${course.colors[0]};--art-b:${course.colors[1]};${thumbnailStyle}">
${image}
        </div>
        <div class="course-body">
          <div class="course-meta">
            <span class="course-category">${escapeHTML(course.category)}</span>
            <span class="badge">${course.score}% AI match</span>
          </div>
          <h3 class="course-title">${escapeHTML(course.title)}</h3>
          <p>${escapeHTML(course.instructor)} - ${escapeHTML(course.certificate)}</p>
          <div class="course-stats">
            <span>${course.rating.toFixed(2)} rating</span>
            <span>${formatNumber(course.students)} students</span>
            <span>${course.lessons} lessons</span>
            <span>${course.hours}h</span>
            <span>${escapeHTML(course.level)}</span>
          </div>
          ${compact ? "" : `<div class="course-tags"><span class="badge">${course.progress}% tracked</span><span class="badge">Certificate</span></div>`}
          <div class="course-meta">
            <strong class="course-price">$${course.price}</strong>
            <div class="course-actions">
              <button class="icon-button save-course ${saved ? "is-saved" : ""}" type="button" data-action="save-course" data-course-id="${escapeHTML(course.id)}" aria-label="Save ${escapeHTML(course.title)}">${saved ? "Saved" : "Save"}</button>
              <button class="icon-button" type="button" data-action="share-course" data-course-id="${escapeHTML(course.id)}" aria-label="Share ${escapeHTML(course.title)}">Share</button>
              <button class="btn btn-primary" type="button" data-action="enroll-course" data-course-id="${escapeHTML(course.id)}">Watch</button>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  function getCourseThumbnail(course) {
    if (course.thumbnail) return course.thumbnail;
    const id = course.video?.youtubeId;
    return id ? `https://img.youtube.com/vi/${encodeURIComponent(id)}/hqdefault.jpg` : "";
  }

  function getCourseFallbackThumbnail(course) {
    const id = course.video?.youtubeId;
    return id ? `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg` : getCourseThumbnail(course);
  }

  function getSavedCourseIds() {
    return getStored("saved_courses", []);
  }

  function toggleSavedCourse(id) {
    const saved = new Set(getSavedCourseIds());
    if (saved.has(id)) {
      saved.delete(id);
    } else {
      saved.add(id);
    }
    setStored("saved_courses", Array.from(saved));
    return saved.has(id);
  }

  function findCourse(id) {
    return data.courses.find((course) => course.id === id)
      || getExternalCourses().find((course) => course.id === id);
  }

  function getExternalCourses() {
    return getStored("external_courses", []);
  }

  function rememberExternalCourses(courses) {
    if (!Array.isArray(courses) || !courses.length) return [];
    const existing = getExternalCourses();
    const merged = new Map(existing.map((course) => [course.id, course]));
    courses.forEach((course) => {
      if (course && course.id && course.video?.youtubeId) merged.set(course.id, course);
    });
    const next = Array.from(merged.values()).slice(-100);
    setStored("external_courses", next);
    return next;
  }

  function shareCourse(course) {
    const url = `${window.location.origin}${window.location.pathname.replace(/[^/]+$/, "")}watch-course.html?course=${encodeURIComponent(course.id)}`;
    if (navigator.share) {
      navigator.share({ title: course.title, text: `Explore ${course.title} on MAT COURSES.`, url }).catch(() => {});
      return;
    }
    navigator.clipboard?.writeText(url);
  }

  async function requestAIResponse(input, options = {}) {
    const mode = options.mode || "coach";
    const fallback = formatAIText(generateAIResponse(input, mode));
    if (window.location.protocol === "file:") {
      return { provider: "fallback", text: fallback };
    }

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 18000);
    const currentUser = getCurrentUser();

    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: input,
          mode,
          course: options.course || "",
          page,
          user: currentUser ? {
            role: currentUser.role,
            plan: currentUser.subscription?.plan || "Free Preview"
          } : null,
          history: Array.isArray(options.history) ? options.history.slice(-8) : []
        }),
        signal: controller.signal
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "AI request failed");
      }
      return {
        provider: result.provider || "nvidia",
        text: formatAIText(result.text || fallback)
      };
    } catch (error) {
      return { provider: "fallback", text: fallback };
    } finally {
      window.clearTimeout(timeout);
    }
  }

  function formatAIText(value) {
    return String(value || "")
      .replace(/[*#`]/g, "")
      .replace(/^\s*(?:[-+]|\u2022|\u25E6|\u2023|\u2043)\s+/gm, "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function isSpeechSupported() {
    return "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  }

  function isSpeechEnabled() {
    return Boolean(getStored("voice_enabled", false));
  }

  function setSpeechEnabled(enabled) {
    const value = Boolean(enabled);
    setStored("voice_enabled", value);
    if (!value) stopSpeech();
    return value;
  }

  function speakText(value, options = {}) {
    if (!isSpeechSupported()) return false;
    const text = formatAIText(value).replace(/\s+/g, " ").trim();
    if (!text) return false;

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = options.lang || "en-US";
    utterance.rate = Number(options.rate || getStored("voice_rate", 0.96));
    utterance.pitch = Number(options.pitch || getStored("voice_pitch", 1));
    utterance.volume = Number(options.volume || 1);

    const voices = window.speechSynthesis.getVoices();
    const preferredVoice = voices.find((voice) => /en/i.test(voice.lang) && /female|natural|zira|aria|samantha/i.test(voice.name))
      || voices.find((voice) => /en/i.test(voice.lang));
    if (preferredVoice) utterance.voice = preferredVoice;

    window.speechSynthesis.speak(utterance);
    return true;
  }

  function stopSpeech() {
    if (isSpeechSupported()) window.speechSynthesis.cancel();
  }

  function initAIWidget() {
    if (page === "ai-teacher") return;
    const widget = document.createElement("div");
    widget.className = "ai-widget";
    widget.innerHTML = `
      <button class="ai-widget-button" type="button" aria-label="Open AI assistant" aria-expanded="false">AI</button>
      <section class="ai-widget-panel" aria-label="Floating AI assistant">
        <div class="panel-head">
          <div><p class="eyebrow">AI assistant</p><h2>MAT Teacher</h2></div>
          <button class="icon-button" type="button" aria-label="Close AI assistant">X</button>
        </div>
        <div class="chat-messages" aria-live="polite"></div>
        <form class="chat-form">
          <label class="sr-only" for="floating-ai-input">Message AI assistant</label>
          <input id="floating-ai-input" type="text" placeholder="Ask for course help..." autocomplete="off">
          <button class="btn btn-primary" type="submit">Send</button>
        </form>
      </section>
    `;
    document.body.appendChild(widget);

    const openButton = $(".ai-widget-button", widget);
    const closeButton = $(".panel-head .icon-button", widget);
    const panel = $(".ai-widget-panel", widget);
    const messages = $(".chat-messages", widget);
    const form = $(".chat-form", widget);
    const input = $("input", form);
    const historyKey = "ai_widget_history";

    function setOpen(open) {
      panel.classList.toggle("is-open", open);
      openButton.setAttribute("aria-expanded", String(open));
      document.body.classList.toggle("ai-open", open && window.innerWidth < 560);
      if (open) input.focus();
    }

    function renderHistory() {
      const history = getStored(historyKey, [
        { role: "ai", text: "I can recommend courses, generate study plans, summarize lessons, and help you keep momentum." }
      ]);
      messages.innerHTML = history.map((item) => `<div class="message ${item.role}">${escapeHTML(item.text)}</div>`).join("");
      messages.scrollTop = messages.scrollHeight;
    }

    function storeMessage(role, text) {
      const history = getStored(historyKey, []);
      history.push({ role, text });
      setStored(historyKey, history.slice(-24));
      renderHistory();
    }

    openButton.addEventListener("click", () => setOpen(!panel.classList.contains("is-open")));
    closeButton.addEventListener("click", () => setOpen(false));
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      storeMessage("user", text);
      const typing = document.createElement("div");
      typing.className = "message ai typing";
      typing.textContent = "Thinking with MAT AI...";
      messages.appendChild(typing);
      messages.scrollTop = messages.scrollHeight;
      const response = await requestAIResponse(text, {
        mode: "coach",
        history: getStored(historyKey, [])
      });
      typing.remove();
      storeMessage("ai", response.text);
      if (isSpeechEnabled()) speakText(response.text);
    });
    renderHistory();
  }

  function generateAIResponse(input, mode = "coach") {
    const text = input.toLowerCase();
    if (text.includes("learner is answering") || text.includes("last checkpoint question:")) {
      return "Result\nPartly Correct\n\nFeedback\nI can see you are answering the previous checkpoint. A complete answer must include the final answer and the reason behind it. If the idea is right but the explanation is missing, it is partly correct.\n\nCorrect Reasoning\nRestate the question, identify the rule, apply it step by step, and check whether the final answer makes sense.\n\nNext Step\nAdd the reason behind your answer so I can mark it more precisely.\n\nCheckpoint Question\nWhat rule or concept did you use to get your answer?";
    }
    if (text.includes("quiz") || mode === "quiz") {
      return "Direct Answer\nI will test understanding, application, reasoning, and correction.\n\nPractice\n1. Define the concept in your own words.\n2. Apply it to one realistic scenario.\n3. Explain why your answer works.\n4. Identify one common mistake.\n5. Connect the concept to a project or job skill.\n\nAnswer Key\nA strong answer is specific, practical, and explains the reason behind the choice.\n\nCheckpoint Question\nCan you defend your answer without looking at notes?";
    }
    if (mode === "socratic") {
      return "Direct Answer\nI will teach by asking one focused question at a time.\n\nWhiteboard Explanation\nYou answer in your own words. I mark the answer as Correct, Partly Correct, or Incorrect, explain the gap, then continue with the next question.\n\nCheckpoint Question\nWhat do you already understand about this topic?";
    }
    if (mode === "exam") {
      return "Direct Answer\nI will run exam-style practice and mark your answers.\n\nWhiteboard Explanation\nI ask a question, you answer, I grade it, explain the marking reason, give the correct reasoning, and continue with the next drill.\n\nCheckpoint Question\nWhat topic should I test first?";
    }
    if (mode === "homework") {
      return "Direct Answer\nSend the homework question and your attempt.\n\nWhiteboard Explanation\nI will check your work, explain the correct method, fix mistakes, and show the reasoning step by step.\n\nCheckpoint Question\nWhat have you tried so far?";
    }
    if (mode === "interview") {
      return "Direct Answer\nI will run a mock interview and grade your answers.\n\nWhiteboard Explanation\nI ask realistic questions, evaluate clarity and correctness, give a model answer, and continue with follow-up questions.\n\nCheckpoint Question\nWhat role or skill should I interview you for?";
    }
    if (mode === "flashcards") {
      return "Direct Answer\nI will create recall-focused flashcards.\n\nWhiteboard Explanation\nEach card will include a prompt, answer, example, common mistake, and review timing.\n\nCheckpoint Question\nWhich topic should become flashcards first?";
    }
    if (text.includes("plan") || mode === "planner") {
      return "Direct Answer\nUse a plan that produces visible output, not only watched lessons.\n\nWhiteboard Explanation\n1. Pick one skill goal.\n2. Study one focused lesson per day.\n3. Complete one practice task after each lesson.\n4. Review mistakes before adding new material.\n5. Build one small project by the end of the week.\n\nNext Step\nChoose the first lesson and define what you will produce today.\n\nCheckpoint Question\nWhat result will prove that today was successful?";
    }
    if (text.includes("code") || text.includes("deploy") || mode === "coding") {
      return "Direct Answer\nProfessional code must be correct, readable, secure, testable, and recoverable.\n\nWorked Solution\n1. Clarify the input and expected output.\n2. Build the smallest correct version.\n3. Validate bad input.\n4. Separate UI, business logic, and data access.\n5. Test success, failure, and edge cases.\n6. Deploy with logging and rollback safety.\n\nCheckpoint Question\nWhat is the most likely failure path?";
    }
    if (text.includes("trading") || mode === "trading") {
      return "Direct Answer\nRisk comes before signals.\n\nWhiteboard Explanation\n1. Define the trade idea.\n2. Set invalidation before entry.\n3. Choose position size based on account risk.\n4. Record the reason for the trade.\n5. Review the outcome without emotion.\n\nCheckpoint Question\nWhat exact condition tells you the trade idea is wrong?";
    }
    if (text.includes("flash") || mode === "flashcards") {
      return "Direct Answer\nGood flashcards train recall, not rereading.\n\nPractice\nCreate cards for concept, definition, real example, common mistake, formula or rule, and one challenge question.\n\nAnswer Key\nEach answer should be short enough to remember but clear enough to explain.\n\nNext Step\nReview the cards today, tomorrow, and three days from now.";
    }
    if (text.includes("business") || mode === "business") {
      return "Direct Answer\nTurn the skill into an offer by connecting it to a painful problem and measurable result.\n\nWhiteboard Explanation\n1. Choose a target customer.\n2. Name the problem they already want solved.\n3. Define the result you can deliver.\n4. Create one proof asset.\n5. Price the first simple version.\n6. Build a repeatable delivery workflow.\n\nCheckpoint Question\nWho would pay for this result and why now?";
    }
    if (text.includes("math") || mode === "math") {
      return "Direct Answer\nSolve by separating known values, unknown value, formula, substitution, calculation, and verification.\n\nWorked Solution\n1. Write what is given.\n2. Write what must be found.\n3. Choose the correct method.\n4. Substitute carefully.\n5. Calculate step by step.\n6. Check whether the answer makes sense.\n\nNext Step\nSend the exact problem and I will solve it line by line.";
    }
    return "Direct Answer\nLearn this in three passes: understand, practice, and apply.\n\nWhiteboard Explanation\nFirst, explain the idea in simple language. Second, practice it in a small controlled task. Third, apply it to a real project, job task, or business outcome.\n\nPractice\nSummarize the topic in five clear sentences, then build one small example.\n\nCheckpoint Question\nWhere does this skill create real value?";
  }

  window.MAT = {
    $,
    $all,
    data,
    escapeHTML,
    formatNumber,
    getStored,
    setStored,
    getCurrentUser,
    setCurrentUser,
    clearCurrentUser,
    isAdmin,
    hasPaidAccess,
    canAccessPage,
    createAdminUser,
    createLearnerUser,
    createCourseCard,
    getCourseThumbnail,
    getCourseFallbackThumbnail,
    getSavedCourseIds,
    findCourse,
    getExternalCourses,
    rememberExternalCourses,
    requestAIResponse,
    formatAIText,
    isSpeechSupported,
    isSpeechEnabled,
    setSpeechEnabled,
    speakText,
    stopSpeech,
    generateAIResponse,
    initReveal
  };
})();
