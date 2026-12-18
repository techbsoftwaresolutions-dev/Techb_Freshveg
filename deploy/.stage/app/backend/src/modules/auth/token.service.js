const jwt = require("jsonwebtoken");
const config = require("../../config");

// The access token carries role and permissions so the common case — "may this
// request do this?" — needs no database round trip. Anything that revokes
// access (blocking a user, changing a role) therefore takes effect on the next
// refresh, which is why access tokens are short next to refresh tokens.
function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user.id || user._id.toString(),
      role: user.role,
      perms: user.permissions,
      name: user.name,
    },
    config.jwt.secret,
    { expiresIn: config.jwt.expiresIn }
  );
}

// No expiry when JWT_REFRESH_EXPIRES_IN is "never" (or empty / 0).
const refreshNeverExpires = () => /^(never|0|)$/i.test(String(config.jwt.refreshExpiresIn || "").trim());

function signRefreshToken(user) {
  return jwt.sign(
    { sub: user.id || user._id.toString(), typ: "refresh" },
    config.jwt.refreshSecret,
    refreshNeverExpires() ? {} : { expiresIn: config.jwt.refreshExpiresIn }
  );
}

const verifyAccessToken = (token) => jwt.verify(token, config.jwt.secret);
const verifyRefreshToken = (token) => jwt.verify(token, config.jwt.refreshSecret);

function issueTokens(user) {
  return {
    accessToken: signAccessToken(user),
    refreshToken: signRefreshToken(user),
    expiresIn: config.jwt.expiresIn,
  };
}

module.exports = {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  issueTokens,
};
