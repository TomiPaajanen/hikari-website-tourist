"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Eyebrow, SectionHeading, TextField, fieldClass, sectionClass, submitClass } from "@/components/ui";

declare global {
  interface Window {
    turnstile?: {
      render: (element: HTMLElement, options: Record<string, unknown>) => string;
      reset: (widgetId?: string) => void;
    };
  }
}

const prefectures = [
  "Hokkaido", "Aomori", "Iwate", "Miyagi", "Akita", "Yamagata", "Fukushima",
  "Ibaraki", "Tochigi", "Gunma", "Saitama", "Chiba", "Tokyo", "Kanagawa",
  "Niigata", "Toyama", "Ishikawa", "Fukui", "Yamanashi", "Nagano", "Gifu",
  "Shizuoka", "Aichi", "Mie", "Shiga", "Kyoto", "Osaka", "Hyogo", "Nara",
  "Wakayama", "Tottori", "Shimane", "Okayama", "Hiroshima", "Yamaguchi",
  "Tokushima", "Kagawa", "Ehime", "Kochi", "Fukuoka", "Saga", "Nagasaki",
  "Kumamoto", "Oita", "Miyazaki", "Kagoshima", "Okinawa", "Outside Japan",
];

const nativeLanguages = ["Japanese", "English", "French", "Spanish", "German", "Chinese", "Italian", "Portuguese", "Russian", "Korean", "Thai", "Other"];
const workTypes = ["Guiding", "Interpretation", "Translation", "Other (office work using foreign languages etc.)"];
const languages = ["English", "French", "Spanish", "German", "Chinese", "Italian", "Portuguese", "Russian", "Korean", "Thai", "Other"];

// Must stay in sync with the API route. Vercel rejects request bodies over 4.5MB (HTTP 413).
const MB = 1024 * 1024;
const maxFileSize = 3 * MB;
const maxCombinedFileSize = 4 * MB;
const photoMaxDimension = 1600;
const resizablePhotoTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

function formatSize(bytes: number) {
  return `${(bytes / MB).toFixed(1)}MB`;
}

// Phone photos are often 4-10MB; shrink them in the browser so they fit the upload limit.
async function shrinkPhoto(file: File): Promise<File> {
  if (!resizablePhotoTypes.has(file.type) || file.size <= 1 * MB) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, photoMaxDimension / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob || blob.size >= file.size) return file;
    const baseName = file.name.replace(/\.[^.]+$/, "") || "photo";
    return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
  } catch {
    return file;
  }
}

const fieldLabels: Record<string, string> = {
  fullName: "Full Name",
  katakanaName: "Name (Katakana)",
  gender: "Gender",
  dateOfBirth: "Date of Birth",
  nationality: "Nationality",
  email: "E-mail Address",
  postalCode: "Postal Code",
  prefecture: "Prefecture",
  address: "Address",
  phone: "Phone Number",
  nativeLanguage: "Native Language",
  desiredWork: "Desired Work",
  languages: "Languages",
  certificateLanguages: "Guide Certificate",
  jlpt: "Japanese Language Proficiency Test",
  additionalLanguageInfo: "Additional Language Information",
  workExperience: "Work Experience",
  affiliatedOrganizations: "Affiliated Organizations",
  aboutYourself: "About Yourself",
  interestedTopics: "Topics of Interest",
  snsAccount: "SNS Account",
  privacy: "Privacy Policy Agreement",
  doubleChecked: "Double-check Confirmation",
  turnstileToken: "Security Check",
  photo: "Photo",
  attachment: "Attachment",
  website: "Form",
};

export function GuideRegistration() {
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<"idle" | "success" | "error">("idle");
  const [message, setMessage] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const widgetIdRef = useRef<string | undefined>(undefined);
  const [turnstileReady, setTurnstileReady] = useState(false);

  useEffect(() => {
    if (window.turnstile) {
      queueMicrotask(() => setTurnstileReady(true));
      return;
    }
    const existingScript = document.querySelector<HTMLScriptElement>('script[data-turnstile="true"]');
    if (existingScript) {
      existingScript.addEventListener("load", () => setTurnstileReady(true), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.dataset.turnstile = "true";
    script.onload = () => setTurnstileReady(true);
    document.head.appendChild(script);
  }, []);

  useEffect(() => {
    if (!turnstileReady || !window.turnstile) return;
    const element = document.querySelector<HTMLElement>("[data-turnstile-widget]");
    if (!element || widgetIdRef.current) return;
    const id = window.turnstile.render(element, {
      sitekey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
      "response-field": false,
      callback: (token: string) => setTurnstileToken(token),
      "expired-callback": () => setTurnstileToken(""),
      "error-callback": () => setTurnstileToken(""),
    });
    widgetIdRef.current = id;
  }, [turnstileReady]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setStatus("idle");
    setMessage("");

    const form = event.currentTarget;
    const formData = new FormData(form);
    formData.set("turnstileToken", turnstileToken);

    const photoValue = formData.get("photo");
    let photo = photoValue instanceof File && photoValue.size > 0 ? photoValue : undefined;
    if (photo) {
      photo = await shrinkPhoto(photo);
      formData.set("photo", photo);
    }
    const attachmentValue = formData.get("attachment");
    const attachment = attachmentValue instanceof File && attachmentValue.size > 0 ? attachmentValue : undefined;

    const sizeError =
      photo && photo.size > maxFileSize
        ? `Your photo is ${formatSize(photo.size)}. Please choose a photo under 3MB.`
        : attachment && attachment.size > maxFileSize
          ? `Your attachment is ${formatSize(attachment.size)}. Please upload a file under 3MB (you can compress it or use a .zip).`
          : (photo?.size ?? 0) + (attachment?.size ?? 0) > maxCombinedFileSize
            ? `Your photo and attachment together are ${formatSize((photo?.size ?? 0) + (attachment?.size ?? 0))}. Please keep them under 4MB combined.`
            : "";
    if (sizeError) {
      setStatus("error");
      setMessage(sizeError);
      setPending(false);
      return;
    }

    try {
      const response = await fetch("/api/guide-applications", {
        method: "POST",
        body: formData,
      });
      if (response.status === 413) {
        setStatus("error");
        setMessage("Your files are too large to upload. Please keep each file under 3MB and both together under 4MB.");
        if (window.turnstile) window.turnstile.reset(widgetIdRef.current);
        setTurnstileToken("");
        return;
      }
      let result: { ok?: boolean; error?: string; fields?: string[] };
      try {
        result = (await response.json()) as { ok?: boolean; error?: string; fields?: string[] };
      } catch {
        setStatus("error");
        setMessage(`The submission service returned an unexpected response (HTTP ${response.status}). Please try again later.`);
        if (window.turnstile) window.turnstile.reset(widgetIdRef.current);
        setTurnstileToken("");
        return;
      }

      if (!response.ok) {
        setStatus("error");
        const fieldNames = result.fields
          ?.map((field) => fieldLabels[field])
          .filter((label): label is string => Boolean(label));
        setMessage(
          fieldNames?.length
            ? `Please check: ${fieldNames.join(", ")}.`
            : result.error || "Please check your information and try again.",
        );
        if (window.turnstile) window.turnstile.reset(widgetIdRef.current);
        setTurnstileToken("");
        return;
      }

      setStatus("success");
      form.reset();
      if (window.turnstile) window.turnstile.reset(widgetIdRef.current);
      setTurnstileToken("");
    } catch {
      setStatus("error");
      setMessage("Could not reach the submission service. Please check your connection and try again.");
      if (window.turnstile) window.turnstile.reset(widgetIdRef.current);
      setTurnstileToken("");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className={sectionClass}>
      <SectionHeading>Tour Guide Registration Form</SectionHeading>
      <div className="mx-auto mb-10 max-w-[44em] space-y-4 text-[13px] leading-[1.85]">
        <p>
          If you would like to register as a guide, please fill out the form below. Please note we are looking for
          people who reside in Japan, and can guide in languages other than Japanese.
        </p>
        <p>After registration, we will notify you when we have jobs available.</p>
      </div>

      <form
        onSubmit={handleSubmit}
        encType="multipart/form-data"
        className="mx-auto flex max-w-[760px] flex-col gap-7 rounded-[3px] border border-sand px-5 py-8 text-left md:p-[38px]"
      >
        {status === "success" ? (
          <div role="status" className="flex flex-col items-center gap-3 py-6 text-center">
            <p className="font-serif text-2xl font-semibold">Thank you!</p>
            <p className="max-w-[32em] text-[13px] leading-[1.85]">
              Your registration has been received. A confirmation email has been sent to you, and we will notify you
              when work becomes available.
            </p>
          </div>
        ) : (
          <>
            <fieldset className="flex flex-col gap-4">
              <legend className="mb-2 w-full text-center">
                <Eyebrow>Basic Information</Eyebrow>
              </legend>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <TextField label="Full Name (in English/Latin characters) *" name="fullName" required maxLength={100} autoComplete="name" />
                <TextField label="Name (Katakana)" name="katakanaName" maxLength={100} />
              </div>

              <fieldset>
                <legend className="mb-2 text-xs">Gender *</legend>
                <div className="flex flex-wrap justify-center gap-6 text-xs">
                  {["Male", "Female", "Other", "Prefer not to say"].map((value) => (
                    <label key={value} className="flex items-center gap-2">
                      <input type="radio" name="gender" value={value} required />
                      {value}
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <TextField label="Date of Birth *" name="dateOfBirth" type="date" required min="1900-01-01" />
                <fieldset>
                  <legend className="mb-1.5 text-xs">Nationality *</legend>
                  <div className="flex gap-6 text-xs">
                    {["Japan", "Other"].map((value) => (
                      <label key={value} className="flex min-h-11 items-center gap-2">
                        <input type="radio" name="nationality" value={value} required />
                        {value}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <TextField label="E-mail Address *" name="email" type="email" maxLength={254} autoComplete="email" required />
                <TextField label="Postal Code *" name="postalCode" maxLength={20} autoComplete="postal-code" required />
              </div>

              <label className="flex flex-col gap-1.5 text-xs">
                Prefecture *
                <select name="prefecture" required className={fieldClass}>
                  <option value="">Please select your prefecture</option>
                  {prefectures.map((prefecture) => (
                    <option key={prefecture} value={prefecture}>{prefecture}</option>
                  ))}
                </select>
              </label>

              <TextField label="Address *" name="address" maxLength={500} autoComplete="street-address" required />
              <TextField label="Phone Number *" name="phone" type="tel" maxLength={30} autoComplete="tel" required />

              <label className="flex flex-col gap-1.5 text-xs">
                Your Photo (optional)
                <input name="photo" type="file" accept=".jpg,.jpeg,.png,.webp,.gif" className={fieldClass} />
                <span className="text-[11px] leading-[1.7]">
                  Any format is acceptable, as long as your face is clearly visible and it conveys your personality.
                  <br />
                  Optional. Max 3MB per file; 4MB combined.
                </span>
              </label>
            </fieldset>

            <fieldset className="flex flex-col gap-5">
              <legend className="mb-2 w-full text-center"><Eyebrow>Skills and Achievements</Eyebrow></legend>

              <label className="flex flex-col gap-1.5 text-xs">
                Native Language
                <select name="nativeLanguage" className={fieldClass}>
                  <option value="">Please select</option>
                  {nativeLanguages.map((language) => (
                    <option key={language} value={language}>{language}</option>
                  ))}
                </select>
                <span className="text-[11px]">If you select “Other,” please specify in the “Additional Language Information” section.</span>
              </label>

              <fieldset>
                <legend className="mb-1.5 text-xs">Desired Work</legend>
                <p className="mb-3 text-[11px]">Please check all items you would like to apply for.</p>
                <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
                  {workTypes.map((value) => (
                    <label key={value} className="flex min-h-7 items-center gap-2">
                      <input type="checkbox" name="desiredWork" value={value} />
                      {value}
                    </label>
                  ))}
                </div>
                <p className="mt-3 text-[11px] leading-[1.7]">
                  Guiding includes multi-day tours, day tours, accompanying visitors to and from certain places etc.
                </p>
              </fieldset>

              <fieldset>
                <legend className="mb-3 text-xs">Languages</legend>
                <p className="mb-3 text-[11px]">Please check all languages you are capable of.</p>
                <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-3">
                  {languages.map((value) => (
                    <label key={value} className="flex min-h-7 items-center gap-2">
                      <input type="checkbox" name="languages" value={value} />
                      {value}
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset>
                <legend className="mb-3 text-xs">Guide Certificate</legend>
                <p className="mb-3 text-[11px]">
                  If you have a “National Government Licensed Guide Interpreter” certificate, please select all languages you are certified.
                </p>
                <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-3">
                  {languages.filter((language) => language !== "Other").map((value) => (
                    <label key={value} className="flex min-h-7 items-center gap-2">
                      <input type="checkbox" name="certificateLanguages" value={value} />
                      {value}
                    </label>
                  ))}
                </div>
                <p className="mt-3 text-[11px] leading-[1.7]">
                  If licensed, please upload a copy of your registration card (front side) in the “Attachment” section.
                  <br />
                  If you have a regional interpreter guide certification, please note it in the next section.
                </p>
              </fieldset>

              <fieldset>
                <legend className="mb-3 text-xs">Japanese Language Proficiency Test (JLPT)</legend>
                <p className="mb-3 text-[11px]">If you are not a native Japanese speaker, please select your level here.</p>
                <select name="jlpt" className={fieldClass}>
                  <option value="">Please select your level</option>
                  {[
                    "Native Japanese speaker",
                    "JLPT N1 or equivalent",
                    "JLPT N2 or equivalent",
                    "JLPT N3 or equivalent",
                    "JLPT N4 or equivalent",
                    "JLPT N5 or equivalent",
                  ].map((value) => (
                    <option key={value} value={value}>{value}</option>
                  ))}
                </select>
                <p className="mt-3 text-[11px]">If certified, please upload a copy of your certificate in the “Attachment” section.</p>
              </fieldset>

              <label className="flex flex-col gap-1.5 text-xs">
                Additional Language Information
                <textarea name="additionalLanguageInfo" rows={3} maxLength={2000} className={fieldClass} />
              </label>
              <label className="flex flex-col gap-1.5 text-xs">
                Work Experience Using Foreign Languages
                <textarea name="workExperience" rows={4} maxLength={3000} className={fieldClass} />
              </label>
              <label className="flex flex-col gap-1.5 text-xs">
                Affiliated Organizations
                <textarea name="affiliatedOrganizations" rows={3} maxLength={2000} className={fieldClass} />
              </label>
              <label className="flex flex-col gap-1.5 text-xs">
                About Yourself
                <textarea name="aboutYourself" rows={5} maxLength={5000} className={fieldClass} />
              </label>
              <label className="flex flex-col gap-1.5 text-xs">
                Tell us about three topics you&apos;re particularly interested in and why.
                <textarea name="interestedTopics" rows={5} maxLength={3000} className={fieldClass} />
                <span className="text-[11px] leading-[1.7]">
                  Examples: Kimono and textile arts, pottery, nature and outdoor activities, food culture, history,
                  shrines and temples, Japanese tea culture, traditional crafts, architecture, and local culture.
                </span>
              </label>

              <label className="flex flex-col gap-1.5 text-xs">
                Attachment
                <input name="attachment" type="file" accept=".zip,.pdf,.jpg,.jpeg,.png,.doc,.docx" className={fieldClass} />
                <span className="text-[11px] leading-[1.7]">
                  Please upload your qualification documents, resume, or portfolio here.
                  <br />
                  Optional. Max 3MB per file; 4MB combined.
                  <br />
                  Note: Please group multiple files into a single .zip file.
                </span>
              </label>

              <TextField label="SNS Account" name="snsAccount" maxLength={500} />
            </fieldset>

            <fieldset className="flex flex-col gap-3">
              <legend className="mb-2 text-center text-xs">
                Please check the following and click the Submit button to register.
              </legend>
              <label className="flex items-start justify-center gap-2 text-xs leading-[1.7]">
                <input type="checkbox" name="privacy" required className="mt-1" />
                <span>
                  I agree to the{" "}
                  <a href="/privacy" target="_blank" rel="noopener noreferrer">privacy policy</a>
                </span>
              </label>
              <label className="flex items-start justify-center gap-2 text-xs leading-[1.7]">
                <input type="checkbox" name="doubleChecked" required className="mt-1" />
                <span>I have double-checked the information provided.</span>
              </label>
              <p className="text-[11px] leading-[1.7]">
                There is no confirmation screen after clicking the Submit button. Please check that you have filled in
                all required fields.
              </p>
              <p className="text-[11px] leading-[1.7]">
                *After submitting the form, a confirmation email will be sent. Please make sure you can receive emails
                from our domain info@toirojourneys.com
              </p>
            </fieldset>

            <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
            <div data-turnstile-widget aria-label="Security check" />
            <button type="submit" disabled={pending || !turnstileToken} className={`${submitClass} disabled:cursor-wait disabled:opacity-60`}>
              {pending ? "Submitting…" : "Submit"}
            </button>
            {status === "error" && (
              <p role="alert" className="text-xs leading-[1.6] text-[#C25E46]">{message}</p>
            )}
          </>
        )}
      </form>
    </section>
  );
}
