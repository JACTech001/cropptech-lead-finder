const form = document.querySelector("#signInForm");
const button = document.querySelector("#submitButton");
const message = document.querySelector("#message");
const emailInput = document.querySelector("#email");
const passwordInput = document.querySelector("#password");
const togglePassword = document.querySelector("#togglePassword");
const forgotPassword = document.querySelector("#forgotPassword");
const recoveryForm = document.querySelector("#recoveryForm");
const recoveryEmail = document.querySelector("#recoveryEmail");
const recoveryButton = document.querySelector("#recoveryButton");
const recoveryMessage = document.querySelector("#recoveryMessage");
const backToSignIn = document.querySelector("#backToSignIn");

function showMessage(text, kind = "error") {
  message.textContent = text;
  message.className = `message visible ${kind}`;
}

function showRecoveryMessage(text, kind = "info") {
  recoveryMessage.textContent = text;
  recoveryMessage.className = `message visible ${kind}`;
}

forgotPassword?.addEventListener("click", () => {
  recoveryEmail.value = emailInput.value.trim();
  form.hidden = true;
  recoveryForm.hidden = false;
  recoveryEmail.focus();
});

backToSignIn?.addEventListener("click", () => {
  recoveryForm.hidden = true;
  form.hidden = false;
  message.textContent = "";
  message.className = "message";
  emailInput.focus();
});

recoveryForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = recoveryEmail.value.trim();
  if (!recoveryEmail.validity.valid || !email) {
    recoveryEmail.focus();
    showRecoveryMessage("Enter a valid account email address.", "error");
    return;
  }
  recoveryButton.disabled = true;
  recoveryButton.textContent = "Sending…";
  try {
    const response = await fetch("/api/auth/request-password-reset", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ email })
    });
    const result = await readJson(response);
    if (!response.ok) throw new Error(result.error || "We couldn't send the password link. Please try again.");
    showRecoveryMessage("If an account exists for that address, a password setup link has been sent. Check your inbox and spam folder.", "info");
    recoveryForm.reset();
  } catch (error) {
    showRecoveryMessage(error.message || "Unable to send the password link right now.", "error");
  } finally {
    recoveryButton.disabled = false;
    recoveryButton.innerHTML = 'Send password link <span aria-hidden="true">→</span>';
  }
});

async function readJson(response) {
  const type = response.headers.get("content-type") || "";
  return type.includes("application/json") ? response.json() : {};
}

togglePassword?.addEventListener("click", () => {
  const showing = passwordInput.type === "text";
  passwordInput.type = showing ? "password" : "text";
  togglePassword.textContent = showing ? "Show" : "Hide";
  togglePassword.setAttribute("aria-pressed", String(!showing));
});

[emailInput, passwordInput].forEach((input) => {
  input.addEventListener("input", () => {
    if (message.classList.contains("visible")) {
      message.textContent = "";
      message.className = "message";
    }
  });
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  message.textContent = "";
  message.className = "message";

  const email = emailInput.value.trim();
  const password = passwordInput.value;
  if (!email || !emailInput.validity.valid) {
    emailInput.focus();
    showMessage("Enter a valid email address.");
    return;
  }
  if (!password) {
    passwordInput.focus();
    showMessage("Enter your password to continue.");
    return;
  }

  button.disabled = true;
  button.textContent = "Signing you in…";
  try {
    const signInResponse = await fetch("/api/auth/sign-in", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ email, password })
    });
    const result = await readJson(signInResponse);
    if (!signInResponse.ok) {
      const reason = result.message || result.error;
      if (signInResponse.status === 401 || signInResponse.status === 400) {
        throw new Error("Those sign-in details could not be verified. Check your email and password, then try again.");
      }
      throw new Error(reason || "We couldn't sign you in right now. Please try again.");
    }

    const sessionResponse = await fetch("/api/auth/session", {
      credentials: "same-origin",
      cache: "no-store"
    });
    const session = await readJson(sessionResponse);
    if (!sessionResponse.ok || !session.user) {
      throw new Error(session.error || "Your sign-in could not be confirmed. Please try again.");
    }
    if (!session.access?.active) {
      throw new Error("Your account is not yet approved for this workspace. Contact your administrator.");
    }
    const admin = ["owner", "administrator"].includes(session.access.role);
    if (!admin && session.access.lead_access === "none" && session.access.career_access === "none") {
      throw new Error("Your account does not currently have workspace access. Contact your administrator.");
    }
    window.location.replace("/");
  } catch (error) {
    showMessage(error.message || "Unable to sign in right now.");
    button.disabled = false;
    button.textContent = "Sign in →";
  }
});