/**
 * Every private file's key starts with this (modules/file-split-s3): the
 * bucket of a file is read from its key alone. A key without it is a
 * public file's (or, with one bucket, any file's).
 */
export const PRIVATE_KEY_PREFIX = "qt-private/"

/** Whether a stored file id is a private file's (split S3 storage). */
export const isPrivateFileKey = (key: string): boolean => key.startsWith(PRIVATE_KEY_PREFIX)
