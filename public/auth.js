const form = document.querySelector("#signInForm");
const button = document.querySelector("#submitButton");
const message = document.querySelector("#message");

async function readJson(response) {
  const type = response.headers.get("content-type") || "";
  return type.includes("application/json") ? response.json() : {};
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  message.textContent = "";
  button.disabled = true;
  button.textContent = "Signing in…";
  try {
    const configResponse = await fetch("/api/auth/config", { cache: "no-store" });
    if (!configResponse.ok) throw new Error("Authentication is not configured for this deployment.");
    const config = await configResponse.json();
    if (!config.baseUrl) throw new Error("Authentication service URL is missing.");
    const authUrl = config.baseUrl.replace(/\/$/, "") + "/sign-in/email";
    const signInResponse = await fetch(authUrl, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({
        email: document.querySelector("#email").value.trim(),
        password: document.querySelector("#password").value
      })
    });
    const result = await readJson(signInResponse);
    if (!signInResponse.ok) throw new Error(result.message || result.error || "Sign-in failed. Check your details and try again.");
    const sessionResponse = await fetch("/api/auth/session", { credentials: "same-origin", cache: "no-store" });
    const session = await readJson(sessionResponse);
    if (!sessionResponse.ok || !session.user) throw new Error(session.error || "Your sign-in could not be confirmed.");
    if (!session.access?.active) throw new Error("Your account is not yet approved for this workspace. Contact the administrator.");
    window.location.replace("/");
  } catch (error) {
    message.textContent = error.message || "Unable to sign in right now.";
  } finally {
    button.disabled = false;
    button.textContent = "Sign in securely";
  }
});