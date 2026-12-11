import { google } from "googleapis";
import { NextResponse } from "next/server";
import { z } from "zod";
import { sendEmail } from "@/lib/resend";
import { subscribe } from "@/lib/mailerlite";
import { guideFileLink, storeGuideFile } from "@/lib/guide-files";

const nativeLanguages = ["Japanese", "English", "French", "Spanish", "German", "Chinese", "Italian", "Portuguese", "Russian", "Korean", "Thai", "Other"] as const;
const workTypes = ["Guiding", "Interpretation", "Translation", "Other (office work using foreign languages etc.)"] as const;
const languages = ["English", "French", "Spanish", "German", "Chinese", "Italian", "Portuguese", "Russian", "Korean", "Thai", "Other"] as const;
const certificateLanguages = ["English", "French", "Spanish", "German", "Chinese", "Italian", "Portuguese", "Russian", "Korean", "Thai"] as const;
const prefectures = [
  "Hokkaido", "Aomori", "Iwate", "Miyagi", "Akita", "Yamagata", "Fukushima",
  "Ibaraki", "Tochigi", "Gunma", "Saitama", "Chiba", "Tokyo", "Kanagawa",
  "Niigata", "Toyama", "Ishikawa", "Fukui", "Yamanashi", "Nagano", "Gifu",
  "Shizuoka", "Aichi", "Mie", "Shiga", "Kyoto", "Osaka", "Hyogo", "Nara",
  "Wakayama", "Tottori", "Shimane", "Okayama", "Hiroshima", "Yamaguchi",
  "Tokushima", "Kagawa", "Ehime", "Kochi", "Fukuoka", "Saga", "Nagasaki",
  "Kumamoto", "Oita", "Miyazaki", "Kagoshima", "Okinawa", "Outside Japan",
] as const;
const jlptLevels = [
  "Native Japanese speaker",
  "JLPT N1 or equivalent",
  "JLPT N2 or equivalent",
  "JLPT N3 or equivalent",
  "JLPT N4 or equivalent",
  "JLPT N5 or equivalent",
] as const;
const optionalValue = <T extends readonly [string, ...string[]]>(values: T) =>
  z.union([z.enum(values), z.literal("")]).default("");
const uniqueList = <T extends z.ZodType>(item: T, maxLength: number) =>
  z.array(item).max(maxLength).refine((values) => new Set(values).size === values.length);

const applicationSchema = z.object({
  fullName: z.string().trim().min(1).max(100),
  katakanaName: z.string().trim().max(100).optional().default(""),
  gender: z.enum(["Male", "Female", "Other", "Prefer not to say"]),
  dateOfBirth: z.string().max(10).regex(/^\d{4}-\d{2}-\d{2}$/),
  nationality: z.enum(["Japan", "Other"]),
  email: z.string().trim().email().max(254),
  postalCode: z.string().trim().min(1).max(20),
  prefecture: z.enum(prefectures),
  address: z.string().trim().min(1).max(500),
  phone: z.string().trim().min(7).max(30).regex(/^\+?[0-9][0-9\s().-]*$/).refine((phone) => {
    const digits = phone.replace(/\D/g, "");
    return digits.length >= 7 && digits.length <= 15;
  }, "Invalid phone number"),
  nativeLanguage: optionalValue(nativeLanguages),
  desiredWork: uniqueList(z.enum(workTypes), workTypes.length),
  languages: uniqueList(z.enum(languages), languages.length),
  certificateLanguages: uniqueList(z.enum(certificateLanguages), certificateLanguages.length),
  jlpt: optionalValue(jlptLevels),
  additionalLanguageInfo: z.string().trim().max(2000).optional().default(""),
  workExperience: z.string().trim().max(3000).optional().default(""),
  affiliatedOrganizations: z.string().trim().max(2000).optional().default(""),
  aboutYourself: z.string().trim().max(5000).optional().default(""),
  interestedTopics: z.string().trim().max(3000).optional().default(""),
  snsAccount: z.string().trim().max(500).optional().default(""),
  privacy: z.literal("on"),
  doubleChecked: z.literal("on"),
  website: z.string().trim().max(200).optional().default(""),
  turnstileToken: z.string().trim().min(1).max(2000),
}).strict();

type Application = z.infer<typeof applicationSchema>;

const rateLimitWindowMs = 10 * 60 * 1000;
const rateLimitMax = 5;
const requestCounts = new Map<string, { count: number; resetAt: number }>();
const maxFileSize = 3 * 1024 * 1024;
// Must match the MailerLite group name exactly. A MailerLite automation
// ("when subscriber joins group") sends the applicant's confirmation email.
const GUIDE_APPLICANTS_GROUP = "Guide applicants";

const allowedFields = new Set([
  "fullName", "katakanaName", "gender", "dateOfBirth", "nationality", "email",
  "postalCode", "prefecture", "address", "phone", "photo", "nativeLanguage",
  "desiredWork", "languages", "certificateLanguages", "jlpt",
  "additionalLanguageInfo", "workExperience", "affiliatedOrganizations",
  "aboutYourself", "interestedTopics", "attachment", "snsAccount", "privacy",
  "doubleChecked", "website", "turnstileToken", "cf-turnstile-response",
]);
const repeatedFields = new Set(["desiredWork", "languages", "certificateLanguages"]);
const fileFields = new Set(["photo", "attachment"]);
const fileNameSchema = z.string().trim().min(1).max(200);
const photoMimeTypes = new Map([
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".png", "image/png"],
  [".webp", "image/webp"],
  [".gif", "image/gif"],
]);
const attachmentExtensions = new Set([".zip", ".pdf", ".jpg", ".jpeg", ".png", ".doc", ".docx"]);
const maxCombinedFileSize = 4 * 1024 * 1024;

function getClientIp(request: Request) {
  return request.headers.get("cf-connecting-ip")
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || request.headers.get("x-real-ip")
    || "unknown";
}

function isRateLimited(ip: string) {
  const now = Date.now();
  if (requestCounts.size >= 10000) {
    for (const [knownIp, entry] of requestCounts) {
      if (entry.resetAt <= now) requestCounts.delete(knownIp);
    }
  }

  const current = requestCounts.get(ip);
  if (!current || current.resetAt <= now) {
    if (requestCounts.size >= 10000) return true;
    requestCounts.set(ip, { count: 1, resetAt: now + rateLimitWindowMs });
    return false;
  }
  if (current.count >= rateLimitMax) return true;
  current.count += 1;
  return false;
}

function isAdult(dateOfBirth: string) {
  const birth = new Date(`${dateOfBirth}T00:00:00Z`);
  if (Number.isNaN(birth.getTime())) return false;
  const [year, month, day] = dateOfBirth.split("-").map(Number);
  if (
    birth.getUTCFullYear() !== year
    || birth.getUTCMonth() + 1 !== month
    || birth.getUTCDate() !== day
  ) return false;
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (birth > today) return false;
  const adult = new Date(Date.UTC(today.getUTCFullYear() - 18, today.getUTCMonth(), today.getUTCDate()));
  const earliest = new Date(Date.UTC(today.getUTCFullYear() - 120, today.getUTCMonth(), today.getUTCDate()));
  return birth <= adult && birth >= earliest;
}

function receivedAtTokyoIso() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((value) => value.type === type)?.value;
  const year = part("year");
  const month = part("month");
  const day = part("day");
  const hour = part("hour");
  const minute = part("minute");
  const second = part("second");
  if (!year || !month || !day || !hour || !minute || !second) {
    throw new Error("Unable to create the received timestamp");
  }
  const milliseconds = String(now.getUTCMilliseconds()).padStart(3, "0");
  return `${year}-${month}-${day}T${hour}:${minute}:${second}.${milliseconds}+09:00`;
}

function text(formData: FormData, name: string) {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function listValues(formData: FormData, name: string) {
  return formData.getAll(name).map(String);
}

function neutralizeFormula(value: string) {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function safeFileName(file: File) {
  return file.name.replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim();
}

async function hasSignature(file: File, bytes: number[], offset = 0) {
  const header = new Uint8Array(await file.slice(0, offset + bytes.length).arrayBuffer());
  return bytes.every((byte, index) => header[offset + index] === byte);
}

async function matchesFileSignature(file: File, extension: string) {
  switch (extension) {
    case ".jpg":
    case ".jpeg":
      return hasSignature(file, [0xff, 0xd8, 0xff]);
    case ".png":
      return hasSignature(file, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case ".gif":
      return (await hasSignature(file, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]))
        || hasSignature(file, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
    case ".webp":
      return (await hasSignature(file, [0x52, 0x49, 0x46, 0x46]))
        && hasSignature(file, [0x57, 0x45, 0x42, 0x50], 8);
    case ".pdf":
      return hasSignature(file, [0x25, 0x50, 0x44, 0x46, 0x2d]);
    case ".zip":
    case ".docx":
      return hasSignature(file, [0x50, 0x4b, 0x03, 0x04]);
    case ".doc":
      return hasSignature(file, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    default:
      return false;
  }
}

async function isAllowedPhoto(file: File) {
  const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
  return photoMimeTypes.get(extension) === file.type
    && matchesFileSignature(file, extension);
}

async function isAllowedAttachment(file: File) {
  const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
  return attachmentExtensions.has(extension) && matchesFileSignature(file, extension);
}

function getSafeHttpStatus(error: unknown) {
  if (typeof error !== "object" || error === null || !("response" in error)) return undefined;
  const response = error.response;
  if (typeof response !== "object" || response === null || !("status" in response)) return undefined;
  return typeof response.status === "number" ? response.status : undefined;
}

async function verifyTurnstile(token: string, ip: string) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return false;
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ secret, response: token, remoteip: ip }),
  });
  if (!response.ok) return false;
  const result = (await response.json()) as { success?: boolean };
  return result.success === true;
}

async function storeFileForSheet(file: File | undefined, fileName: string, kind: "photo" | "attachment", origin: string) {
  if (!file) return "";
  try {
    const pathname = await storeGuideFile(file, fileName, kind);
    return guideFileLink(origin, pathname);
  } catch {
    console.error(`Guide application ${kind} upload to Blob failed.`);
    return `${fileName} (upload failed - see notification email)`;
  }
}

async function appendApplication(application: Application, photoCell: string, attachmentCell: string) {
  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const privateKey = process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  const sheetId = process.env.GOOGLE_SHEET_ID;
  if (!clientEmail || !privateKey || !sheetId) throw new Error("Google Sheets configuration is unavailable");

  const auth = new google.auth.GoogleAuth({
    credentials: { client_email: clientEmail, private_key: privateKey },
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  const sheets = google.sheets({ version: "v4", auth });
  await sheets.spreadsheets.values.append({
    spreadsheetId: sheetId,
    range: "Sheet1!A:Y",
    valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS",
    requestBody: {
      values: [[
        neutralizeFormula(application.fullName),
        neutralizeFormula(application.katakanaName),
        neutralizeFormula(application.gender),
        neutralizeFormula(application.dateOfBirth),
        neutralizeFormula(application.nationality),
        neutralizeFormula(application.email),
        neutralizeFormula(application.postalCode),
        neutralizeFormula(application.prefecture),
        neutralizeFormula(application.address),
        neutralizeFormula(application.phone),
        neutralizeFormula(photoCell),
        neutralizeFormula(application.nativeLanguage),
        neutralizeFormula(application.desiredWork.join(", ")),
        neutralizeFormula(application.languages.join(", ")),
        neutralizeFormula(application.certificateLanguages.join(", ")),
        neutralizeFormula(application.jlpt),
        neutralizeFormula(application.additionalLanguageInfo),
        neutralizeFormula(application.workExperience),
        neutralizeFormula(application.affiliatedOrganizations),
        neutralizeFormula(application.aboutYourself),
        neutralizeFormula(application.interestedTopics),
        neutralizeFormula(attachmentCell),
        neutralizeFormula(application.snsAccount),
        neutralizeFormula(receivedAtTokyoIso()),
        "new",
      ]],
    },
  });
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  if (isRateLimited(ip)) {
    return NextResponse.json({ error: "Too many requests. Please try again later." }, { status: 429 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  for (const key of formData.keys()) {
    if (!allowedFields.has(key)) {
      return NextResponse.json({ error: "Please check your information." }, { status: 400 });
    }
    if (!repeatedFields.has(key) && formData.getAll(key).length > 1) {
      return NextResponse.json(
        { error: "Please check your information.", fields: [key] },
        { status: 400 },
      );
    }
    if (formData.getAll(key).some((value) => fileFields.has(key) ? !(value instanceof File) : typeof value !== "string")) {
      return NextResponse.json(
        { error: "Please check your information.", fields: [key] },
        { status: 400 },
      );
    }
  }

  if (text(formData, "website")) {
    return NextResponse.json({ ok: true });
  }

  const parsed = applicationSchema.safeParse({
    fullName: text(formData, "fullName"),
    katakanaName: text(formData, "katakanaName"),
    gender: text(formData, "gender"),
    dateOfBirth: text(formData, "dateOfBirth"),
    nationality: text(formData, "nationality"),
    email: text(formData, "email"),
    postalCode: text(formData, "postalCode"),
    prefecture: text(formData, "prefecture"),
    address: text(formData, "address"),
    phone: text(formData, "phone"),
    nativeLanguage: text(formData, "nativeLanguage"),
    desiredWork: listValues(formData, "desiredWork"),
    languages: listValues(formData, "languages"),
    certificateLanguages: listValues(formData, "certificateLanguages"),
    jlpt: text(formData, "jlpt"),
    additionalLanguageInfo: text(formData, "additionalLanguageInfo"),
    workExperience: text(formData, "workExperience"),
    affiliatedOrganizations: text(formData, "affiliatedOrganizations"),
    aboutYourself: text(formData, "aboutYourself"),
    interestedTopics: text(formData, "interestedTopics"),
    snsAccount: text(formData, "snsAccount"),
    privacy: formData.get("privacy"),
    doubleChecked: formData.get("doubleChecked"),
    website: text(formData, "website"),
    turnstileToken: text(formData, "turnstileToken") || text(formData, "cf-turnstile-response"),
  });

  if (!parsed.success) {
    const fields = [...new Set(
      parsed.error.issues
        .map((issue) => issue.path[0])
        .filter((field): field is string => typeof field === "string"),
    )];
    return NextResponse.json(
      { error: "Please check your information.", fields },
      { status: 400 },
    );
  }
  if (!isAdult(parsed.data.dateOfBirth)) {
    return NextResponse.json(
      { error: "Please check your information.", fields: ["dateOfBirth"] },
      { status: 400 },
    );
  }
  const application = parsed.data;

  const photoValue = formData.get("photo");
  const photo = photoValue instanceof File && photoValue.size > 0 ? photoValue : undefined;
  if (photo) {
    const photoIsValid = photo.size <= maxFileSize
      && fileNameSchema.safeParse(safeFileName(photo)).success
      && await isAllowedPhoto(photo);
    if (!photoIsValid) {
      return NextResponse.json({ error: "Please check the uploaded files." }, { status: 400 });
    }
  }

  const attachmentValue = formData.get("attachment");
  const attachment = attachmentValue instanceof File && attachmentValue.size > 0 ? attachmentValue : undefined;
  if (attachment) {
    const attachmentIsValid = attachment.size <= maxFileSize
      && fileNameSchema.safeParse(safeFileName(attachment)).success
      && await isAllowedAttachment(attachment);
    if (!attachmentIsValid) {
      return NextResponse.json({ error: "Please check the uploaded files." }, { status: 400 });
    }
  }
  if ((photo?.size ?? 0) + (attachment?.size ?? 0) > maxCombinedFileSize) {
    return NextResponse.json({ error: "Please check the uploaded files." }, { status: 400 });
  }

  let turnstileValid = false;
  try {
    turnstileValid = await verifyTurnstile(application.turnstileToken, ip);
  } catch {
    turnstileValid = false;
  }
  if (!turnstileValid) {
    return NextResponse.json({ error: "Please complete the security check." }, { status: 400 });
  }

  const photoName = photo ? safeFileName(photo) : "";
  const attachmentName = attachment ? safeFileName(attachment) : "";

  const origin = process.env.SITE_URL || new URL(request.url).origin;
  const [photoCell, attachmentCell] = await Promise.all([
    storeFileForSheet(photo, photoName, "photo", origin),
    storeFileForSheet(attachment, attachmentName, "attachment", origin),
  ]);

  try {
    await appendApplication(application, photoCell, attachmentCell);
  } catch (error) {
    const status = getSafeHttpStatus(error);
    console.error(`Guide application Sheets append failed (HTTP ${status ?? "unknown"}).`);
    return NextResponse.json(
      { error: "Unable to save your application right now. Please try again later." },
      { status: 500 },
    );
  }

  try {
    const attachments = [];
    if (photo) {
      attachments.push({ filename: photoName, content: Buffer.from(await photo.arrayBuffer()).toString("base64") });
    }
    if (attachment) {
      attachments.push({ filename: attachmentName, content: Buffer.from(await attachment.arrayBuffer()).toString("base64") });
    }
    await sendEmail({
      to: "info@toirojourneys.com",
      replyTo: application.email,
      subject: "Tour guide registration application",
      text: `Name: ${application.fullName}\nEmail: ${application.email}\nPhone: ${application.phone}`,
      attachments,
    }).catch(() => {
      console.error("Guide application notification email failed.");
    });
    try {
      await subscribe({
        email: application.email,
        fields: { name: application.fullName },
        groups: [GUIDE_APPLICANTS_GROUP],
      });
    } catch {
      // Fall back to a plain confirmation so the applicant still hears back.
      console.error("Guide application MailerLite subscribe failed; sending fallback confirmation.");
      await sendEmail({
        to: application.email,
        replyTo: "info@toirojourneys.com",
        subject: "Tour guide registration received",
        text: `Thank you, ${application.fullName}.\n\nWe have received your tour guide registration. We will notify you when work becomes available.\n\nTOIRO Journeys\ninfo@toirojourneys.com`,
      }).catch(() => {
        console.error("Guide application fallback confirmation email failed.");
      });
    }
  } catch {
    console.error("Guide application email processing failed.");
  }

  return NextResponse.json({ ok: true });
}
