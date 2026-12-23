(() => {
  const $ = (selector) => document.querySelector(selector);
  const status = (message, isError = false) => {
    const node = $("#careerAiStatus");
    if (node) { node.textContent = message; node.classList.toggle("is-error", isError); }
  };
  const formatBytes = (bytes) => bytes < 1024 * 1024 ? Math.round(bytes / 1024) + " KB" : (bytes / 1024 / 1024).toFixed(1) + " MB";
  const saveCareerProfile = async () => {
    const form = $("#careerProfileForm");
    if (form && typeof careerSaveProfileForm === "function") careerSaveProfileForm();
    await careerPersist();
  };

  async function extractCv(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) throw new Error("CV must be 5 MB or smaller.");
    const name = file.name.toLowerCase();
    let text = "";
    if (name.endsWith(".pdf") || file.type === "application/pdf") {
      if (!window.pdfjsLib) throw new Error("The PDF reader did not load. Refresh the page and try again.");
      pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
      const document = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
      const pages = [];
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
        const page = await document.getPage(pageNumber);
        const content = await page.getTextContent();
        pages.push(content.items.map((item) => item.str).join(" "));
      }
      text = pages.join("\n");
    } else if (name.endsWith(".docx") || file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
      if (!window.mammoth) throw new Error("The DOCX reader did not load. Refresh the page and try again.");
      const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
      text = result.value || "";
    } else {
      throw new Error("Please upload a PDF or DOCX file.");
    }
    text = text.replace(/\u0000/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    if (text.length < 100) throw new Error("No readable text was found. If this is a scanned CV, upload a text-based PDF or DOCX.");
    return text.slice(0, 30000);
  }

  document.addEventListener("change", async (event) => {
    if (event.target.id !== "careerCvFile") return;
    const file = event.target.files?.[0];
    if (!file) return;
    const label = $("#careerCvStatus");
    const meta = $("#careerCvMeta");
    label.textContent = "Reading CV…";
    try {
      const cvText = await extractCv(file);
      careerState.profile = { ...careerState.profile, cvText, cvFileName: file.name, cvUploadedAt: new Date().toISOString() };
      await saveCareerProfile();
      label.textContent = file.name;
      meta.textContent = formatBytes(file.size) + " · " + cvText.length.toLocaleString() + " characters extracted and saved privately";
      status("CV saved. Applications will use this document as the source of truth.");
    } catch (error) {
      label.textContent = "CV upload failed";
      meta.textContent = error.message;
      status(error.message, true);
      event.target.value = "";
    }
  });

  document.addEventListener("click", async (event) => {
    const jobButton = event.target.closest("[data-career-ai-job]");
    if (jobButton) {
      const job = careerState.opportunities.find((item) => item.id === jobButton.dataset.careerAiJob);
      if (job) {
        $("#careerAiJobTitle").value = job.title || "";
        $("#careerAiCompany").value = job.company || "";
        $("#careerAiRecipient").value = job.applicationEmail || "";
        $("#careerAiContactStatus").textContent = job.applicationEmail ? "Email supplied by the job listing. Verify it before sending." : "No recipient email supplied yet. Use Find public recruiter email.";
        $("#careerAiJobDescription").value = job.description || "";
        window.careerSelectedContactJob = job;
        careerShowTab("profile");
        status("Vacancy loaded. Choose a draft type and generate your application.");
        $("#careerWriterTitle")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      return;
    }
    if (event.target.closest("#careerAiGenerate")) {
      const button = $("#careerAiGenerate");
      const profile = { ...careerState.profile };
      const form = $("#careerProfileForm");
      if (form) Object.assign(profile, Object.fromEntries(new FormData(form).entries()));
      const job = {
        title: $("#careerAiJobTitle").value.trim(),
        company: $("#careerAiCompany").value.trim(),
        description: $("#careerAiJobDescription").value.trim()
      };
      if (!profile.cvText) return status("Upload your CV first. The AI needs your actual experience and qualifications.", true);
      if (!job.title || !job.description) return status("Enter a job title and full job description, or select a vacancy from the jobs list.", true);
      if (!job.company) return status("Enter the employer or company name. It will be included in every application message.", true);
      button.disabled = true;
      button.textContent = "Generating…";
      status("Comparing the vacancy with your CV and preparing a tailored draft…");
      try {
        const result = await careerApi("/api/career/ai-draft", {
          method: "POST",
          body: JSON.stringify({ profile, job, kind: $("#careerAiKind").value, tone: $("#careerAiTone").value })
        });
        $("#careerAiDraft").value = result.draft || "";
        status("Draft ready. Review and edit it before sending.");
      } catch (error) {
        status(error.message, true);
      } finally {
        button.disabled = false;
        button.innerHTML = '<i data-lucide="sparkles"></i> Generate draft';
        if (window.lucide) lucide.createIcons();
      }
    }
    if (event.target.closest("#careerAiFindContact")) {
      const button = $("#careerAiFindContact");
      const job = window.careerSelectedContactJob || null;
      if (!job || !job.url) return status("Select a vacancy from the job list first. For manually entered roles, use the employer's official careers page.", true);
      button.disabled = true;
      $("#careerAiContactStatus").textContent = "Checking the public job listing and available company contact pages…";
      try {
        const result = await careerApi("/api/career/contact", { method: "POST", body: JSON.stringify({ job }) });
        if (result.emails?.length) {
          const first = result.emails[0];
          $("#careerAiRecipient").value = first.email;
          $("#careerAiContactStatus").textContent = result.message + " " + result.emails.map(item => item.email + " (" + item.source + ")").join(" · ");
        } else {
          $("#careerAiContactStatus").textContent = result.message + (result.applyUrl ? " Apply here: " + result.applyUrl : "");
        }
      } catch (error) {
        $("#careerAiContactStatus").textContent = error.message;
      } finally {
        button.disabled = false;
      }
    }
    if (event.target.closest("#careerAiCopy")) {
      const draft = $("#careerAiDraft").value;
      if (!draft.trim()) return status("Generate or write a draft first.", true);
      try { await navigator.clipboard.writeText(draft); status("Draft copied."); }
      catch { status("Clipboard access was blocked. Select and copy the draft manually.", true); }
    }
    if (event.target.closest("#careerAiCopyRecipient")) {
      const recipient = $("#careerAiRecipient").value.trim();
      if (!recipient) return status("Enter or find a recruiter email address first.", true);
      try { await navigator.clipboard.writeText(recipient); status("Recipient email copied."); }
      catch { $("#careerAiRecipient").focus(); $("#careerAiRecipient").select(); status("Select and copy the recipient email manually.", true); }
    }
    if (event.target.closest("#careerAiEmail")) {
      const draft = $("#careerAiDraft").value.trim();
      if (!draft) return status("Generate or write a draft first.", true);
      const firstLine = draft.split("\n").find((line) => /^subject\s*:/i.test(line)) || "";
      const subject = firstLine.replace(/^subject\s*:/i, "").trim() || "Job application – " + $("#careerAiJobTitle").value.trim();
      const body = draft.replace(/^subject\s*:[^\n]*\n?/i, "").replace(/\r?\n/g, "\r\n").trim();
      const recipient = $("#careerAiRecipient").value.trim();
      if (!recipient || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(recipient)) return status("Enter or discover a valid recruiter email before opening the email app.", true);
      const params = new URLSearchParams({ subject, body });
      const mailto = "mailto:" + recipient + "?" + params.toString();
      if (/Android/i.test(navigator.userAgent)) {
        // ACTION_SENDTO with Gmail's standard EXTRA_* fields; avoid Chrome's webmail handler.
        const intent = "intent:#Intent;action=android.intent.action.SENDTO;scheme=mailto;package=com.google.android.gm" +
          ";S.android.intent.extra.EMAIL=" + encodeURIComponent(recipient) +
          ";S.android.intent.extra.SUBJECT=" + encodeURIComponent(subject) +
          ";S.android.intent.extra.TEXT=" + encodeURIComponent(body) + ";end";
        window.location.href = intent;
        status("Requesting Gmail. If Android does not open a populated compose window, use Copy message and Copy recipient below.");
      } else {
        window.location.href = mailto;
      }
    }
    if (event.target.closest("#careerAiWhatsApp")) {
      const draft = $("#careerAiDraft").value.trim();
      if (!draft) return status("Generate or write a draft first.", true);
      window.open("https://wa.me/?text=" + encodeURIComponent(draft), "_blank", "noopener,noreferrer");
    }
  });

  document.addEventListener("DOMContentLoaded", () => {
    const cv = careerState.profile || {};
    if (cv.cvFileName) {
      $("#careerCvStatus").textContent = cv.cvFileName;
      $("#careerCvMeta").textContent = "Saved privately · " + (cv.cvUploadedAt ? new Date(cv.cvUploadedAt).toLocaleDateString() : "CV available");
    }
  });
})();
