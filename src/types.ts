export type UserRole = 'student' | 'admin' | 'super_admin';
export type VerificationStatus = 'pending' | 'approved' | 'rejected';

export interface AdminPermissions {
  cards: boolean;
  content: boolean;
  lectures: boolean;
  full: boolean;
}

export interface AdminScope {
  allYears: boolean;
  years: string[];
  allSpecialties: boolean;
  specialties: string[];
}

export interface UserProfile {
  id: string;
  email: string;
  password?: string; // Local preview auth only
  fullName: string;
  year: string;
  specialty: string;
  telegram?: string;
  phone?: string;
  role: UserRole;
  adminPermissions: AdminPermissions;
  adminScope?: AdminScope;
  verificationStatus: VerificationStatus;
  rejectionReason?: string;
  idCardImage?: string; // Preview/local data URL — deleted immediately upon approval
  idCardStoragePath?: string; // Private Supabase Storage path in 'id-cards' bucket — wiped to null upon approval
  badge?: string | null; // e.g. 'ممثل دفعة' | 'مشرف' | null (بدون شارة)
  isBanned: boolean;
  profileCompleted: boolean; // false for fresh Google OAuth accounts until they complete year/specialty/card
  createdAt: string;
}

export interface PostComment {
  id: string;
  postId: string;
  authorId: string;
  content: string;
  imageUrl?: string;
  createdAt: string;
}

export interface Post {
  id: string;
  authorId: string;
  tag: string;
  content: string;
  images: string[]; // max 3
  likedBy: string[];
  comments: PostComment[];
  isPinned: boolean;
  commentsLocked: boolean;
  editedAt?: string;
  createdAt: string;
}

export type DonationCategory = 'book' | 'notes' | 'electronics';
export type DonationType = 'free' | 'exchange' | 'nominal';
export type DonationStatus = 'available' | 'completed';

export interface Donation {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  year: string;
  specialty: string;
  category: DonationCategory;
  type: DonationType;
  priceNote?: string;
  imageUrl?: string;
  telegram?: string;
  status: DonationStatus;
  createdAt: string;
}

export type LectureFileType = 'lecture' | 'notes' | 'past_exams';

export interface Lecture {
  id: string;
  ownerId: string;
  subjectName: string;
  year: string;
  specialty: string;
  fileType: LectureFileType;
  url: string;
  description: string;
  createdAt: string;
  editedAt?: string;
}

export type ReportTargetType = 'post' | 'comment' | 'donation';
export type ReportStatus = 'open' | 'resolved' | 'dismissed';

export interface ReportItem {
  id: string;
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  parentPostId?: string;
  previewText: string;
  reason: string;
  status: ReportStatus;
  createdAt: string;
}

export type NotificationType = 'comment' | 'broadcast' | 'verification' | 'system';

export interface AppNotification {
  id: string;
  userId: string | null; // null = broadcast
  targetYear?: string;
  targetSpecialty?: string;
  type: NotificationType;
  title: string;
  body: string;
  readBy: string[];
  createdAt: string;
}

export interface AppConfig {
  years: string[];
  specialties: string[];
  postTags: string[];
  allowStudentsAddLectures: boolean;
}

export interface AppDatabase {
  users: UserProfile[];
  posts: Post[];
  donations: Donation[];
  lectures: Lecture[];
  reports: ReportItem[];
  notifications: AppNotification[];
  config: AppConfig;
}

export type AppTab = 'feed' | 'lectures' | 'donations' | 'notifications' | 'profile' | 'admin';
