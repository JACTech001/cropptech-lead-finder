const form = document.querySelector("#resetForm");
const msg = document.querySelector("#msg");
const button = document.querySelector("#submit");
const passwordInput = document.querySelector("#password");
const confirmInput = document.querySelector("#confirm");
const strengthBar = document.querySelector("#strengthBar");
const matchMessage = document.querySelector("#matchMessage");

function showMessage(text, kind = "error") {
  msg.textContent = text;
  msg.className = `message visible ${kind}`;
}

document.querySelectorAll("[data-toggle]").forEach((toggle) => {
  toggle.addEventListener("click", () => {
    const input = document.getElementById(toggle.dataset.toggle);
    const showing = input.type === "text";
    input.type = showing ? "password" : "text";
    toggle.textContent = showing ? "Show" : "Hide";
  });
});

function updatePasswordFeedback() {
  const value = passwordInput.value;
  let score = 0;
  if (value.length >= 10) score++;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score++;
  if (/\d/.test(value)) score++;
  if (/[^A-Za-z0-9]/.test(value)) score++;
  strengthBar.style.width = `${[0, 25, 50, 75, 100][score]}%`;
  if (!confirmInput.value) {
    matchMessage.textContent = "";
  } else if (value === confirmInput.value) {
    matchMessage.textContent = "Passwords match.";
    matchMessage.style.color = "#176b49";
  } else {
    matchMessage.textContent = "Passwords do not match yet.";
    matchMessage.style.color = "#a8323a";
  }
}
passwordInput.addEventListener("input", updatePasswordFeedback);
confirmInput.addEventListener("input", updatePasswordFeedback);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  msg.textContent = "";
  msg.className = "message";
  const password = passwordInput.value;
  const confirm = confirmInput.value;
  const token = new URLSearchParams(location.search).get("token");

  if (!token) {
    showMessage("This password link is incomplete or expired. Contact your workspace administrator for a new link.");
    return;
  }
  if (password.length < 10) {
    passwordInput.focus();
    showMessage("Your password must contain at least 10 characters.");
    return;
  }
  if (password !== confirm) {
    confirmInput.focus();
    showMessage("The passwords do not match. Check both fields and try again.");
    return;
  }

  button.disabled = true;
  button.textContent = "Updating password…";
  try {
    const response = await fetch("/api/auth/reset-password", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ token, newPassword: password })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || data.error || "We couldn't update your password. The link may have expired.");
    }
    showMessage("Your password has been updated. Redirecting you to sign in…", "success");
    form.reset();
    strengthBar.style.width = "0";
    window.setTimeout(() => location.replace("/auth.html"), 1600);
  } catch (error) {
    showMessage(error.message || "Password update failed. Please try again.");
    button.disabled = false;
    button.textContent = "Update password";
  }
});