// Windows error codes in words a person can act on.
const REASONS = {
  EBUSY: "it's open in another program. Close it and try again",
  EPERM: "Windows didn't allow it. Check that the file isn't read-only or in use",
  EACCES: "Windows didn't allow it. Check that the file isn't read-only or in use",
  ENOSPC: 'the drive is full. Free up some space and try again',
  ENOENT: "it's no longer there",
  EEXIST: 'a file with that name appeared at the same moment. Sort again to place it',
  ENAMETOOLONG: 'its full path is too long for Windows. Move it to a shorter folder first',
  EIO: "the drive couldn't be read. Check the cable or the drive",
};

// A plain-words reason for an error, from its code (EBUSY, EACCES, ...).
export function why(e) {
  return REASONS[e && e.code] || (e && e.message) || 'something went wrong';
}
