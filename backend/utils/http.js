import mongoose from "mongoose";

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function notFound(message = "Resource not found.") {
  return new HttpError(404, message);
}

function badRequest(message) {
  return new HttpError(400, message);
}

function requireValue(value, message) {
  if (!value) {
    throw badRequest(message);
  }
  return value;
}

function idParam(value) {
  if (!mongoose.isValidObjectId(value)) {
    throw badRequest("A valid resource ID is required.");
  }
  return value;
}

function pageOptions(query) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(query.limit, 10) || 20)
  );
  return { page, limit, skip: (page - 1) * limit };
}

function parseISODateTime(value, fieldName) {
  if (
    typeof value !== "string" ||
    !/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
  ) {
    throw badRequest(`${fieldName} must be an ISO date-time with a timezone offset.`);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw badRequest(`${fieldName} must be a valid date-time.`);
  }
  return date;
}

function publicUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    roles: user.roles?.length ? user.roles : [user.role],
    phone: user.phone,
    accountStatus: user.accountStatus,
    emailVerified: user.emailVerified,
    avatarUrl: user.avatarUrl || user.googlePicture || null,
    hasCustomAvatar: Boolean(user.avatarUrl),
  };
}

export {
  HttpError,
  badRequest,
  idParam,
  notFound,
  pageOptions,
  parseISODateTime,
  publicUser,
  requireValue,
};
