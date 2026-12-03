const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const ROLES = ['admin', 'lead', 'engineer', 'stakeholder'];

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters'],
      maxlength: [60, 'Name cannot exceed 60 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Email is invalid'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [8, 'Password must be at least 8 characters'],
      select: false,
    },
    role: { type: String, enum: { values: ROLES, message: 'Role {VALUE} is not supported' }, default: 'stakeholder' },
    team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', default: null },
    isActive: { type: Boolean, default: true },
    twoFactor: {
      enabled: { type: Boolean, default: false },
      secret: { type: String, select: false, default: null },
      pendingSecret: { type: String, select: false, default: null },
      recoveryCodes: { type: [String], select: false, default: [] },
      enabledAt: Date,
    },
    failedLoginAttempts: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, default: null },
    passwordChangedAt: Date,
    mustChangePassword: { type: Boolean, default: false },
    lastLoginAt: Date,
  },
  { timestamps: true }
);

userSchema.index({ role: 1, isActive: 1 });
userSchema.index({ team: 1 });

userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 10);
  if (!this.isNew) this.passwordChangedAt = new Date();
});

userSchema.methods.matchPassword = function matchPassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

userSchema.methods.isLocked = function isLocked() {
  return Boolean(this.lockUntil && this.lockUntil.getTime() > Date.now());
};

userSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.password;
    delete ret.failedLoginAttempts;
    delete ret.__v;
    if (ret.twoFactor) {
      ret.twoFactor = { enabled: Boolean(ret.twoFactor.enabled), enabledAt: ret.twoFactor.enabledAt || null };
    }
    ret.isLocked = Boolean(ret.lockUntil && new Date(ret.lockUntil).getTime() > Date.now());
    return ret;
  },
});

userSchema.statics.ROLES = ROLES;

module.exports = mongoose.model('User', userSchema);
