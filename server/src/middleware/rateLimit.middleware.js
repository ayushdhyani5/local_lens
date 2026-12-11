// Rate Limiting Middleware: simple in-memory fixed-window limiter for
// sensitive endpoints (auth, reporting, appeals). Suitable for a single
// instance dev/small deployment; swap for Redis-backed limiting at scale.

const buckets = new Map();

const sweep = () => {
    const now = Date.now();
    for (const [key, entry] of buckets) {
        if (now > entry.resetAt) buckets.delete(key);
    }
};

/**
 * @param {number} maxRequests requests allowed per window
 * @param {number} windowMs window length in milliseconds
 * @param {string} keyPrefix namespace for the bucket key
 */
export const rateLimit = (maxRequests, windowMs, keyPrefix = 'rl') => {
    return (req, res, next) => {
        sweep();
        const key = `${keyPrefix}:${req.ip || req.socket.remoteAddress}`;
        const now = Date.now();
        let entry = buckets.get(key);

        if (!entry || now > entry.resetAt) {
            entry = { count: 0, resetAt: now + windowMs };
            buckets.set(key, entry);
        }

        entry.count += 1;
        if (entry.count > maxRequests) {
            const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
            res.set('Retry-After', String(retryAfter));
            return res.status(429).json({
                success: false,
                message: `Too many requests. Please try again in ${retryAfter} seconds.`,
                errors: [],
            });
        }

        next();
    };
};
