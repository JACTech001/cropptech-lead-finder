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
const verificationForm = document.querySelector("#verificationForm");
const verificationEmail = document.querySelector("#verificationEmail");
const verificationCode = document.querySelector("#verificationCode");
const verifyButton = document.querySelector("#verifyButton");
const resendVerification = document.querySelector("#resendVerification");
const backFromVerification = document.querySelector("#backFromVerification");
const verificationMessage = document.querySelector("#verificationMessage");

function showVerificationMessage(text, kind = "info") {
  verificationMessage.textContent = text;
  verificationMessage.className = `message visible ${kind}`;
}

async function sendVerificationCode(email) {
  const response = await fetch("/api/auth/send-verification-otp", {
    method: "POST", credentials: "same-origin",
    headers: { "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify({ email, type: "email-verification" })
  });
  const result = await readJson(response);
  if (!response.ok) throw new Error(result.message || result.error || "We couldn't send a verification code. Please try again.");
  return result;
}

async function openVerification(email) {
  form.hidden = true;
  recoveryForm.hidden = true;
  verificationForm.hidden = false;
  verificationEmail.value = email;
  verificationCode.value = "";
  try {
    await sendVerificationCode(email);
    showVerificationMessage("A verification code has been sent. Check your inbox and spam folder.", "info");
  } catch (error) {
    showVerificationMessage(error.message || "Unable to send a verification code.", "error");
  }
  verificationCode.focus();
}

backFromVerification?.addEventListener("click", () => {
  verificationForm.hidden = true;
  form.hidden = false;
  verificationMessage.textContent = "";
  verificationMessage.className = "message";
  emailInput.focus();
});

resendVerification?.addEventListener("click", async () => {
  resendVerification.disabled = true;
  try {
    await sendVerificationCode(verificationEmail.value.trim());
    showVerificationMessage("A new verification code has been sent. Check your inbox and spam folder.", "info");
  } catch (error) {
    showVerificationMessage(error.message || "Unable to resend the code.", "error");
  } finally {
    resendVerification.disabled = false;
  }
});

verificationForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = verificationEmail.value.trim();
  const otp = verificationCode.value.trim();
  if (!/^[0-9]{6,8}$/.test(otp)) {
    showVerificationMessage("Enter the verification code from your email.", "error");
    verificationCode.focus();
    return;
  }
  verifyButton.disabled = true;
  verifyButton.textContent = "Verifying…";
  try {
    const response = await fetch("/api/auth/verify-email-otp", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ email, otp })
    });
    const result = await readJson(response);
    if (!response.ok) throw new Error(result.message || result.error || "That code could not be verified. Request a new code and try again.");
    showVerificationMessage("Email verified. Sign in with your email and password to continue.", "info");
    verificationForm.hidden = true;
    form.hidden = false;
    passwordInput.focus();
  } catch (error) {
    showVerificationMessage(error.message || "Unable to verify this email.", "error");
  } finally {
    verifyButton.disabled = false;
    verifyButton.innerHTML = 'Verify email <span aria-hidden="true">→</span>';
  }
});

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
      const verificationRequired = /email.?not.?verified|verification.?required|verify.?email/i.test(String(reason || result.code || ""));
      if (verificationRequired) {
        await openVerification(email);
        throw new Error("Verify your email address to finish signing in.");
      }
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
    if (!verificationForm.hidden && /Verify your email address/.test(error.message || "")) showVerificationMessage(error.message, "info");
    else showMessage(error.message || "Unable to sign in right now.");
    button.disabled = false;
    button.textContent = "Sign in →";
  }
});