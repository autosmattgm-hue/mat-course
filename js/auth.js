(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", () => {
    const MAT = window.MAT;
    const params = new URLSearchParams(window.location.search);
    const selectedPlan = params.get("plan");
    const selectedBilling = params.get("billing") || "monthly";

    MAT.$all("[data-auth-tab]").forEach((button) => {
      button.addEventListener("click", () => {
        const target = button.dataset.authTab;
        MAT.$all("[data-auth-tab]").forEach((item) => item.classList.toggle("is-active", item === button));
        MAT.$all("[data-auth-panel]").forEach((panel) => {
          panel.hidden = panel.dataset.authPanel !== target;
        });
      });
    });

    const loginForm = MAT.$("#login-form");
    const signupForm = MAT.$("#signup-form");

    loginForm?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const message = MAT.$(".form-message", loginForm);
      if (!loginForm.checkValidity()) {
        message.textContent = "Check the highlighted fields and try again.";
        loginForm.reportValidity();
        return;
      }

      const email = MAT.$("#login-email").value.trim().toLowerCase();

      if (email === "admin@matcourses.ai") {
        message.innerHTML = 'Admin accounts use the dedicated <a href="admin-login.html">admin login</a>.';
        return;
      }

      const password = MAT.$("#login-password").value;
      const serverUser = await loginWithServerAccount({ email, password, message });
      if (serverUser === false) return;
      if (serverUser) {
        MAT.setCurrentUser(serverUser);
        message.textContent = serverUser.subscription?.sharedLogin
          ? "Free login verified. Opening the full platform..."
          : serverUser.subscription?.freePass
          ? "Free pass verified. Opening the full platform..."
          : "Account verified. Opening dashboard...";
        window.setTimeout(() => redirectAfterAuth(serverUser), 650);
        return;
      }

      if (!isEmailAddress(email)) {
        message.textContent = "Enter a valid email or a valid free login.";
        return;
      }

      const paidAccounts = MAT.getStored("paid_accounts", {});
      const user = MAT.createLearnerUser({
        email,
        name: email.split("@")[0] || "MAT Learner",
        plan: paidAccounts[email] || null
      });

      MAT.setCurrentUser(user);
      message.textContent = user.role === "admin"
        ? "Admin access verified. Opening full platform..."
        : user.subscription.status === "active"
          ? "Paid learner access verified. Opening dashboard..."
          : "Free account verified. Choose a plan to unlock the full platform.";
      window.setTimeout(() => redirectAfterAuth(user), 650);
    });

    signupForm?.addEventListener("submit", (event) => {
      event.preventDefault();
      const message = MAT.$(".form-message", signupForm);
      if (!signupForm.checkValidity()) {
        message.textContent = "Check the highlighted fields and try again.";
        signupForm.reportValidity();
        return;
      }

      const name = MAT.$("#signup-name").value.trim();
      const email = MAT.$("#signup-email").value.trim().toLowerCase();
      const plan = selectedPlan ? decodeURIComponent(selectedPlan) : null;
      const user = MAT.createLearnerUser({ name, email, plan });

      if (plan) {
        user.subscription.billing = selectedBilling;
        user.subscription.activatedAt = new Date().toISOString();
        const paidAccounts = MAT.getStored("paid_accounts", {});
        paidAccounts[email] = plan;
        MAT.setStored("paid_accounts", paidAccounts);
      }

      MAT.setCurrentUser(user);
      message.textContent = plan
        ? "Plan selected. Production checkout should confirm this with a payment webhook."
        : "Free account created. Choose a plan to unlock courses, AI teacher, videos, and dashboard.";
      window.setTimeout(() => redirectAfterAuth(user), 750);
    });

    MAT.$all(".auth-form").forEach((form) => {
      if (form === loginForm || form === signupForm) return;
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const message = MAT.$(".form-message", form);
        if (!form.checkValidity()) {
          message.textContent = "Check the highlighted fields and try again.";
          form.reportValidity();
          return;
        }
        message.textContent = "Security step accepted for this frontend preview.";
      });
    });

    const password = MAT.$("#signup-password");
    const bar = MAT.$(".strength-meter span");
    const text = MAT.$("#password-strength-text");
    if (password && bar && text) {
      password.addEventListener("input", () => {
        const value = password.value;
        let score = 0;
        if (value.length >= 8) score += 1;
        if (/[A-Z]/.test(value)) score += 1;
        if (/[0-9]/.test(value)) score += 1;
        if (/[^A-Za-z0-9]/.test(value)) score += 1;
        const width = [0, 25, 52, 78, 100][score];
        const labels = ["Very weak", "Weak", "Moderate", "Strong", "Elite-grade"];
        bar.style.width = `${width}%`;
        bar.style.background = score >= 3 ? "var(--mint)" : score === 2 ? "var(--gold)" : "var(--coral)";
        text.textContent = `${labels[score]} password strength`;
      });
    }

    const otpInputs = MAT.$all(".otp-grid input");
    otpInputs.forEach((input, index) => {
      input.addEventListener("input", () => {
        input.value = input.value.replace(/\D/g, "").slice(0, 1);
        if (input.value && otpInputs[index + 1]) otpInputs[index + 1].focus();
      });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Backspace" && !input.value && otpInputs[index - 1]) otpInputs[index - 1].focus();
      });
    });

    function redirectAfterAuth(user) {
      const returnTo = MAT.getStored("return_to", null);
      const returnPage = pageKeyFromUrl(returnTo);
      MAT.setStored("return_to", null);

      if (returnTo && MAT.canAccessPage(returnPage, user)) {
        window.location.href = returnTo;
        return;
      }

      if (user.role === "admin") {
        window.location.href = "admin.html";
        return;
      }

      window.location.href = user.subscription.status === "active" ? "dashboard.html" : "pricing.html";
    }

    function pageKeyFromUrl(url) {
      if (!url) return "home";
      const filename = String(url).split("?")[0].split("#")[0] || "index.html";
      if (filename === "index.html" || filename === "/") return "home";
      return filename.replace(".html", "");
    }

    async function loginWithServerAccount({ email, password, message }) {
      if (window.location.protocol === "file:") return null;
      message.textContent = "Checking secure account credentials...";
      try {
        const response = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password })
        });
        const result = await response.json();

        if (response.status === 404) return null;

        if (!response.ok) {
          message.textContent = result.error || "Login failed.";
          return false;
        }

        if (result.session) {
          MAT.setStored("admin_session", result.session);
        }

        return result.user || null;
      } catch (error) {
        message.textContent = "Server login is unavailable, using frontend preview access.";
        return null;
      }
    }

    function isEmailAddress(value) {
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ""));
    }

  });
})();
