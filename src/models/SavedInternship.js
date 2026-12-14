import mongoose from 'mongoose';

const savedInternshipSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Student reference is required'],
    },
    internship: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Internship',
      required: [true, 'Internship reference is required'],
    },
  },
  {
    timestamps: true,
  }
);

savedInternshipSchema.index({ student: 1, internship: 1 }, { unique: true });
savedInternshipSchema.index({ student: 1, createdAt: -1 });

export const SavedInternship = mongoose.model('SavedInternship', savedInternshipSchema);
