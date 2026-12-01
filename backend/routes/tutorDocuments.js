import { requireAuth, requireVerifiedEmail } from "../middleware/auth.js";
import { HttpError, idParam } from "../utils/http.js";
import { getPrivateDocumentsBucket } from "../utils/supabaseStorage.js";
import {
  publicIdentityDocument,
  publicQualification,
} from "../utils/qualifications.js";
import express from "express";
import multer from "multer";
import { randomUUID } from "node:crypto";
import Tutor from "../models/Tutor.js";

const router = express.Router();
const maxFileSizeBytes = 5 * 1024 * 1024;
const allowedTypes = new Map([
  ["application/pdf", "pdf"],
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxFileSizeBytes, files: 1 },
  fileFilter(req, file, callback) {
    if (!allowedTypes.has(file.mimetype)) {
      callback(new HttpError(400, "Upload a PDF, JPG, or PNG document."));
      return;
    }
    callback(null, true);
  },
});

function ensureApplicationEditable(tutor) {
  if (tutor.applicationStatus !== "DRAFT") {
    throw new HttpError(409, "Application documents are locked after the application is submitted.");
  }
}

function sanitizedFileName(name) {
  return name.replace(/[\\/\u0000-\u001f\u007f]/g, "_").slice(0, 200);
}

async function findTutorForApplication(userId) {
  const tutor = await Tutor.findOne({ userId })
    .select([
      "+identityDocument.reference",
      "+identityDocument.name",
      "+identityDocument.mimeType",
      "+identityDocument.sizeBytes",
      "+identityDocument.uploadedAt",
      "+qualifications.documentReference",
      "+qualifications.documentName",
      "+qualifications.documentMimeType",
      "+qualifications.documentSizeBytes",
      "+qualifications.documentUploadedAt",
    ].join(" "));
  if (!tutor) {
    throw new HttpError(404, "Complete your tutor profile first.");
  }
  ensureApplicationEditable(tutor);
  return tutor;
}

function receiveDocument(req, res, next) {
  upload.single("document")(req, res, error => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      next(new HttpError(413, "The document must be 5 MB or smaller."));
      return;
    }
    next(error);
  });
}

function hasValidSignature(file) {
  if (file.mimetype === "application/pdf") {
    return file.buffer.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  if (file.mimetype === "image/png") {
    return file.buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    );
  }
  return file.buffer.length >= 3 &&
    file.buffer[0] === 0xff &&
    file.buffer[1] === 0xd8 &&
    file.buffer[2] === 0xff;
}

router.post(
  "/profile/identity-document",
  requireAuth,
  requireVerifiedEmail,
  receiveDocument,
  async (req, res) => {
    if (!req.file) {
      throw new HttpError(400, "Choose an identity document to upload.");
    }
    if (!hasValidSignature(req.file)) {
      throw new HttpError(400, "The selected file does not match its file type.");
    }
    const tutor = await findTutorForApplication(req.user.id);
    const { client, bucketName } = await getPrivateDocumentsBucket();
    const previousPath = tutor.identityDocument?.reference;
    const extension = allowedTypes.get(req.file.mimetype);
    const storagePath = `${req.user.id}/identity/${randomUUID()}.${extension}`;
    const { error: uploadError } = await client.storage
      .from(bucketName)
      .upload(storagePath, req.file.buffer, {
        contentType: req.file.mimetype,
        cacheControl: "3600",
        upsert: false,
      });
    if (uploadError) {
      console.error("Tutor identity document upload failed.");
      throw new HttpError(502, "Unable to store the identity document. Please try again.");
    }

    tutor.identityDocument = {
      reference: storagePath,
      name: sanitizedFileName(req.file.originalname),
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
      uploadedAt: new Date(),
    };
    try {
      await tutor.save();
    } catch (error) {
      await client.storage.from(bucketName).remove([storagePath]);
      throw error;
    }

    if (previousPath) {
      const { error: removeError } = await client.storage
        .from(bucketName)
        .remove([previousPath]);
      if (removeError) {
        console.error("Unable to remove a replaced tutor identity document.");
      }
    }
    res.status(201).json({
      identityDocument: publicIdentityDocument(tutor.identityDocument),
    });
  }
);

router.delete(
  "/profile/identity-document",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const tutor = await findTutorForApplication(req.user.id);
    const storagePath = tutor.identityDocument?.reference;
    if (!storagePath) {
      throw new HttpError(404, "Identity document not found.");
    }
    const { client, bucketName } = await getPrivateDocumentsBucket();
    tutor.identityDocument = undefined;
    await tutor.save();
    const { error } = await client.storage.from(bucketName).remove([storagePath]);
    if (error) {
      console.error("Unable to remove a deleted tutor identity document from storage.");
      throw new HttpError(
        502,
        "The identity document was detached from your profile but could not be removed from storage. Contact support."
      );
    }
    res.json({ identityDocument: publicIdentityDocument(null) });
  }
);

router.post(
  "/profile/qualifications",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const { title, institution, year, subject } = req.body || {};
    if (
      typeof title !== "string" || !title.trim() ||
      typeof institution !== "string" || !institution.trim() ||
      typeof subject !== "string" || !subject.trim() || subject.trim().length > 100 ||
      !Number.isInteger(Number(year)) ||
      Number(year) < 1950 || Number(year) > new Date().getFullYear()
    ) {
      throw new HttpError(400, "Qualification title, institution, teaching subject, and a valid passing year are required.");
    }
    const tutor = await findTutorForApplication(req.user.id);
    const qualification = {
      title: title.trim(),
      institution: institution.trim(),
      year: Number(year),
      subject: subject.trim(),
    };
    tutor.qualifications.push(qualification);
    await tutor.save();
    res.status(201).json({
      qualification: publicQualification(tutor.qualifications.at(-1)),
    });
  }
);

router.patch(
  "/profile/qualifications/:qualificationId",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const qualificationId = idParam(req.params.qualificationId);
    const subject = req.body?.subject;
    if (typeof subject !== "string" || !subject.trim() || subject.trim().length > 100) {
      throw new HttpError(400, "Choose the teaching subject this qualification supports.");
    }
    const tutor = await findTutorForApplication(req.user.id);
    const qualification = tutor.qualifications.id(qualificationId);
    if (!qualification) {
      throw new HttpError(404, "Qualification not found.");
    }
    qualification.subject = subject.trim();
    await tutor.save();
    res.json({ qualification: publicQualification(qualification) });
  }
);

router.post(
  "/profile/qualifications/:qualificationId/document",
  requireAuth,
  requireVerifiedEmail,
  receiveDocument,
  async (req, res) => {
    if (!req.file) {
      throw new HttpError(400, "Choose a document to upload.");
    }
    if (!hasValidSignature(req.file)) {
      throw new HttpError(400, "The selected file does not match its file type.");
    }
    const qualificationId = idParam(req.params.qualificationId);
    const tutor = await findTutorForApplication(req.user.id);
    const qualification = tutor.qualifications.id(qualificationId);
    if (!qualification) {
      throw new HttpError(404, "Qualification not found.");
    }

    const { client, bucketName } = await getPrivateDocumentsBucket();
    const previousPath = qualification.documentReference;
    const extension = allowedTypes.get(req.file.mimetype);
    const storagePath = `${req.user.id}/${qualificationId}/${randomUUID()}.${extension}`;
    const { error: uploadError } = await client.storage
      .from(bucketName)
      .upload(storagePath, req.file.buffer, {
        contentType: req.file.mimetype,
        cacheControl: "3600",
        upsert: false,
      });
    if (uploadError) {
      console.error("Tutor qualification document upload failed.");
      throw new HttpError(502, "Unable to store the document. Please try again.");
    }

    qualification.documentReference = storagePath;
    qualification.documentName = sanitizedFileName(req.file.originalname);
    qualification.documentMimeType = req.file.mimetype;
    qualification.documentSizeBytes = req.file.size;
    qualification.documentUploadedAt = new Date();
    try {
      await tutor.save();
    } catch (error) {
      await client.storage.from(bucketName).remove([storagePath]);
      throw error;
    }

    if (previousPath) {
      const { error: removeError } = await client.storage
        .from(bucketName)
        .remove([previousPath]);
      if (removeError) {
        console.error("Unable to remove a replaced tutor document.");
      }
    }
    res.status(201).json({
      qualification: publicQualification(qualification),
    });
  }
);

router.delete(
  "/profile/qualifications/:qualificationId/document",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const qualificationId = idParam(req.params.qualificationId);
    const tutor = await findTutorForApplication(req.user.id);
    const qualification = tutor.qualifications.id(qualificationId);
    if (!qualification?.documentReference) {
      throw new HttpError(404, "Qualification document not found.");
    }
    const { client, bucketName } = await getPrivateDocumentsBucket();
    const storagePath = qualification.documentReference;
    qualification.documentReference = undefined;
    qualification.documentName = undefined;
    qualification.documentMimeType = undefined;
    qualification.documentSizeBytes = undefined;
    qualification.documentUploadedAt = undefined;
    await tutor.save();
    const { error } = await client.storage.from(bucketName).remove([storagePath]);
    if (error) {
      console.error("Unable to remove a deleted tutor document from storage.");
      throw new HttpError(
        502,
        "The document was detached from your profile but could not be removed from storage. Contact support."
      );
    }
    res.json({ qualification: publicQualification(qualification) });
  }
);

router.delete(
  "/profile/qualifications/:qualificationId",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const qualificationId = idParam(req.params.qualificationId);
    const tutor = await findTutorForApplication(req.user.id);
    const qualification = tutor.qualifications.id(qualificationId);
    if (!qualification) {
      throw new HttpError(404, "Qualification not found.");
    }
    const storagePath = qualification.documentReference;
    qualification.deleteOne();
    await tutor.save();

    if (storagePath) {
      const { client, bucketName } = await getPrivateDocumentsBucket();
      const { error } = await client.storage.from(bucketName).remove([storagePath]);
      if (error) {
        console.error("Unable to remove a deleted tutor document from storage.");
        throw new HttpError(
          502,
          "The qualification was removed, but its document could not be removed from storage. Contact support."
        );
      }
    }
    res.status(204).end();
  }
);

export default router;
