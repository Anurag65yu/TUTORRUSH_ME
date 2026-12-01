function publicQualification(qualification) {
  return {
    _id: qualification._id,
    title: qualification.title,
    institution: qualification.institution,
    year: qualification.year,
    subject: qualification.subject,
    hasDocument: Boolean(qualification.documentReference),
    documentName: qualification.documentName,
    documentMimeType: qualification.documentMimeType,
    documentSizeBytes: qualification.documentSizeBytes,
    documentUploadedAt: qualification.documentUploadedAt,
  };
}

function publicIdentityDocument(document) {
  return {
    hasDocument: Boolean(document?.reference),
    name: document?.name,
    mimeType: document?.mimeType,
    sizeBytes: document?.sizeBytes,
    uploadedAt: document?.uploadedAt,
  };
}

export { publicIdentityDocument, publicQualification };
