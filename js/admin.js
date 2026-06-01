(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", () => {
    const MAT = window.MAT;
    const form = MAT?.$("#free-pass-form");
    if (!MAT || !form) return;

    const message = MAT.$(".form-message", form);
    const credentialsBox = MAT.$("#free-pass-credentials");
    const list = MAT.$("#free-pass-list");

    loadFreePasses();

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!form.checkValidity()) {
        message.textContent = "Enter a valid email and use at least 8 characters if you set a password.";
        form.reportValidity();
        return;
      }

      const session = getAdminSession();
      if (!session) {
        message.innerHTML = 'Admin session expired. Please <a href="admin-login.html">login again</a>.';
        return;
      }

      const payload = {
        name: MAT.$("#free-pass-name").value.trim(),
        email: MAT.$("#free-pass-email").value.trim().toLowerCase(),
        password: MAT.$("#free-pass-password").value.trim()
      };

      message.textContent = "Creating secure free pass...";
      try {
        const response = await fetch("/api/admin/free-passes", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.token}`
          },
          body: JSON.stringify(payload)
        });
        const result = await response.json();

        if (!response.ok) {
          message.textContent = result.error || "Free pass could not be created.";
          return;
        }

        renderCredentials(result.credentials, result.generatedPassword);
        message.textContent = "Free pass ready. The learner can login without payment.";
        form.reset();
        await loadFreePasses();
      } catch (error) {
        message.textContent = "Free pass server is unavailable.";
      }
    });

    async function loadFreePasses() {
      const session = getAdminSession();
      if (!session) {
        renderList([]);
        return;
      }

      try {
        const response = await fetch("/api/admin/free-passes", {
          headers: { Authorization: `Bearer ${session.token}` }
        });
        const result = await response.json();
        renderList(response.ok ? result.accounts || [] : []);
      } catch (error) {
        renderList([]);
      }
    }

    function getAdminSession() {
      const session = MAT.getStored("admin_session", null);
      if (!session?.token || !session?.expiresAt) return null;
      if (new Date(session.expiresAt).getTime() <= Date.now()) return null;
      return session;
    }

    function renderCredentials(credentials, generatedPassword) {
      if (!credentialsBox || !credentials) return;
      credentialsBox.hidden = false;
      credentialsBox.innerHTML = `
        <div><span>Login email</span><strong>${MAT.escapeHTML(credentials.email)}</strong></div>
        <div><span>Password</span><strong>${MAT.escapeHTML(credentials.password)}</strong></div>
        <p>${generatedPassword ? "A secure password was generated automatically." : "The custom password was saved for this learner."}</p>
        <button class="btn btn-secondary" type="button" data-copy-free-pass>Copy Credentials</button>
      `;
      MAT.$("[data-copy-free-pass]", credentialsBox)?.addEventListener("click", async () => {
        const text = `MAT COURSES free pass\nLogin: ${credentials.email}\nPassword: ${credentials.password}\nURL: ${window.location.origin}/login.html`;
        try {
          await navigator.clipboard.writeText(text);
          message.textContent = "Free pass credentials copied.";
        } catch (error) {
          message.textContent = "Copy is unavailable. Select the credentials and copy them manually.";
        }
      });
    }

    function renderList(accounts) {
      if (!list) return;
      const rows = accounts.length
        ? accounts.map((account) => `
          <div role="row">
            <span>${MAT.escapeHTML(account.name)}</span>
            <span>${MAT.escapeHTML(account.email)}</span>
            <span>${MAT.escapeHTML(account.status)}</span>
            <span>${formatDate(account.issuedAt)}</span>
            <span>${formatDate(account.lastLoginAt)}</span>
          </div>
        `).join("")
        : '<div role="row"><span>No free passes yet</span><span>Create one above</span><span>Ready</span><span>-</span><span>-</span></div>';

      list.innerHTML = `
        <div role="row"><strong>Name</strong><strong>Email</strong><strong>Status</strong><strong>Issued</strong><strong>Last login</strong></div>
        ${rows}
      `;
    }

    function formatDate(value) {
      if (!value) return "-";
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return "-";
      return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(date);
    }
  });
})();
