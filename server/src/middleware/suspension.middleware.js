// Suspension Middleware: blocks restricted actions for users whose suspension
// is still active. Enforcement is server-side — hiding UI buttons is not enough.
import { ApiError } from '../../utils/ApiError.js';

export const rejectIfSuspended = (req, res, next) => {
  const user = req.user;
  if (user && user.suspended_until && new Date(user.suspended_until) > new Date()) {
    const until = new Date(user.suspended_until).toLocaleString();
    return next(
      new ApiError(
        403,
        `Your account is suspended until ${until}. You cannot perform this action.`
      )
    );
  }
  next();
};
