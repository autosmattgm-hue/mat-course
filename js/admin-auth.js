(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", () => {
    const MAT = window.MAT;
    const form = MAT.$("#admin-login-form");
    if (!form) return;

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const message = MAT.$(".form-message", form);
      if (!form.checkValidity()) {
        message.textContent = "Enter the admin email and password.";
        form.reportValidity();
        return;
      }

      if (window.location.protocol === "file:") {
        message.textContent = "Admin login requires http://localhost:4173/admin-login.html.";
        return;
      }

      const email = MAT.$("#admin-email").value.trim().toLowerCase();
      const password = MAT.$("#admin-password").value;
      message.textContent = "Verifying operator credentials...";

      try {
        const response = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password })
        });
        const result = await response.json();
        if (!response.ok) {
          message.textContent = result.error || "Admin login failed.";
          return;
        }

        MAT.setCurrentUser(result.user);
        if (result.session) {
          MAT.setStored("admin_session", result.session);
        }
        message.textContent = "Admin verified. Opening operator console...";
        window.setTimeout(() => {
          const returnTo = MAT.getStored("return_to", "admin.html");
          MAT.setStored("return_to", null);
          window.location.href = returnTo && MAT.canAccessPage(pageKeyFromUrl(returnTo), result.user)
            ? returnTo
            : "admin.html";
        }, 650);
      } catch (error) {
        message.textContent = "Admin login server is unavailable.";
      }
    });

    function pageKeyFromUrl(url) {
      const filename = String(url || "admin.html").split("?")[0].split("#")[0] || "admin.html";
      if (filename === "index.html" || filename === "/") return "home";
      return filename.replace(".html", "");
    }
  });
})();
