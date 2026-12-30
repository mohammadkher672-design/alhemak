import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTelegramUrl,
  canAccessAdminPanel,
  canAddLecture,
  canEditOrDeleteDonation,
  canEditOrDeleteLecture,
  canEditOrDeletePost,
  canManageAdmins,
  canManageContent,
  canManageLectures,
  canReviewCardForUser,
  canReviewCards,
  detectLinkSourceLabel,
  filterAndSortDonations,
  filterAndSortLectures,
  filterAndSortPosts,
  formatAdminScopeSummary,
  formatRelativeTimeAr,
  getNextAcademicYear,
  getVisibleNotifications,
  isWithinAdminScope,
  normalizeTelegramHandle,
  sanitizeExternalUrl,
} from './logic';
import type { AppNotification, Donation, Lecture, Post, UserProfile } from '../types';

const student: UserProfile = {
  id: 'u1',
  email: 's@alhemak.edu',
  fullName: 'سارة علي',
  year: 'السنة الثالثة',
  specialty: 'تحكم وأتمتة',
  role: 'student',
  adminPermissions: { cards: false, content: false, lectures: false, full: false },
  verificationStatus: 'approved',
  isBanned: false,
  profileCompleted: true,
  createdAt: '2026-01-01T00:00:00Z',
};

const scopedAdmin: UserProfile = {
  ...student,
  id: 'u2',
  role: 'admin',
  adminPermissions: { cards: true, content: false, lectures: true, full: false },
  adminScope: {
    allYears: false,
    years: ['السنة الثالثة'],
    allSpecialties: false,
    specialties: ['تحكم وأتمتة'],
  },
};

const superAdmin: UserProfile = {
  ...student,
  id: 'u3',
  role: 'super_admin',
  adminPermissions: { cards: true, content: true, lectures: true, full: true },
  adminScope: { allYears: true, years: [], allSpecialties: true, specialties: [] },
};

const samplePosts: Post[] = [
  {
    id: 'p1',
    authorId: 'u1',
    tag: 'أسئلة دراسية',
    content: 'كيف نحل دارة PID بالتكامل؟',
    images: [],
    likedBy: [],
    comments: [],
    isPinned: false,
    commentsLocked: false,
    createdAt: '2026-03-02T10:00:00Z',
  },
  {
    id: 'p2',
    authorId: 'u3',
    tag: 'إعلانات',
    content: 'موعد مذاكرة التحكم الآلي يوم الخميس',
    images: [],
    likedBy: [],
    comments: [],
    isPinned: true,
    commentsLocked: false,
    createdAt: '2026-03-01T08:00:00Z',
  },
  {
    id: 'p3',
    authorId: 'u2',
    tag: 'مشاريع',
    content: 'روبوت متتبع للخط باستخدام Arduino',
    images: [],
    likedBy: [],
    comments: [],
    isPinned: false,
    commentsLocked: false,
    createdAt: '2026-03-03T12:00:00Z',
  },
];

test('filterAndSortPosts keeps pinned posts first and filters by tag/query', () => {
  const all = filterAndSortPosts(samplePosts, {
    tag: 'الكل',
    query: '',
    usersById: { u1: student, u2: scopedAdmin, u3: superAdmin },
  });
  assert.equal(all[0].id, 'p2');
  assert.equal(all[1].id, 'p3');
  assert.equal(all[2].id, 'p1');

  const onlyProjects = filterAndSortPosts(samplePosts, {
    tag: 'مشاريع',
    query: 'arduino',
    usersById: { u1: student, u2: scopedAdmin, u3: superAdmin },
  });
  assert.equal(onlyProjects.length, 1);
  assert.equal(onlyProjects[0].id, 'p3');
});

test('filterAndSortDonations places available items before completed items', () => {
  const donations: Donation[] = [
    {
      id: 'd1',
      ownerId: 'u1',
      title: 'كتاب دارات كهربائية',
      description: 'نظيف جداً',
      year: 'السنة الثانية',
      specialty: 'طاقة كهربائية',
      category: 'book',
      type: 'free',
      status: 'completed',
      createdAt: '2026-03-05T00:00:00Z',
    },
    {
      id: 'd2',
      ownerId: 'u1',
      title: 'حساس ألتراسونيك مع أردوينو',
      description: 'للمشاريع المخبرية',
      year: 'السنة الثالثة',
      specialty: 'تحكم وأتمتة',
      category: 'electronics',
      type: 'free',
      status: 'available',
      createdAt: '2026-03-04T00:00:00Z',
    },
  ];
  const res = filterAndSortDonations(donations, {
    year: 'الكل',
    specialty: 'الكل',
    category: 'all',
    type: 'free',
    query: '',
  });
  assert.equal(res[0].id, 'd2');
  assert.equal(res[1].id, 'd1');
});

test('filterAndSortLectures matches year, specialty, fileType, and keyword', () => {
  const lectures: Lecture[] = [
    {
      id: 'l1',
      ownerId: 'u1',
      subjectName: 'تحكم آلي 1',
      year: 'السنة الثالثة',
      specialty: 'تحكم وأتمتة',
      fileType: 'lecture',
      url: 'https://drive.google.com/a',
      description: 'لابلاس',
      createdAt: '2026-03-03T00:00:00Z',
    },
    {
      id: 'l2',
      ownerId: 'u2',
      subjectName: 'آلات كهربائية',
      year: 'السنة الثالثة',
      specialty: 'طاقة كهربائية',
      fileType: 'past_exams',
      url: 'https://t.me/power',
      description: 'دورات',
      createdAt: '2026-03-04T00:00:00Z',
    },
  ];
  const autoFiltered = filterAndSortLectures(lectures, {
    year: 'السنة الثالثة',
    specialty: 'تحكم وأتمتة',
    fileType: 'all',
    query: '',
  });
  assert.equal(autoFiltered.length, 1);
  assert.equal(autoFiltered[0].id, 'l1');
  assert.equal(filterAndSortLectures(lectures, { year: 'الكل', specialty: 'الكل', fileType: 'past_exams', query: '' }).length, 1);
});

test('Scoped Multi-Admin RBAC enforces year and specialty boundaries strictly', () => {
  assert.equal(canAccessAdminPanel(student), false);
  assert.equal(canAccessAdminPanel(scopedAdmin), true);
  assert.equal(canReviewCards(scopedAdmin), true);
  assert.equal(canManageLectures(scopedAdmin), true);
  assert.equal(canManageContent(scopedAdmin), false);
  assert.equal(canManageAdmins(scopedAdmin), false);
  assert.equal(canManageAdmins(superAdmin), true);

  const inScopeStudent: UserProfile = { ...student, id: 'u9', year: 'السنة الثالثة', specialty: 'تحكم وأتمتة' };
  const outScopeStudent: UserProfile = { ...student, id: 'u10', year: 'السنة الرابعة', specialty: 'حواسيب' };

  assert.equal(isWithinAdminScope(scopedAdmin, { year: 'السنة الثالثة', specialty: 'تحكم وأتمتة' }), true);
  assert.equal(isWithinAdminScope(scopedAdmin, { year: 'السنة الرابعة', specialty: 'تحكم وأتمتة' }), false);
  assert.equal(canReviewCardForUser(scopedAdmin, inScopeStudent), true);
  assert.equal(canReviewCardForUser(scopedAdmin, outScopeStudent), false);
  assert.equal(canReviewCardForUser(superAdmin, outScopeStudent), true);

  const inScopeLec: Lecture = {
    id: 'li',
    ownerId: 'u9',
    subjectName: 'تحكم',
    year: 'السنة الثالثة',
    specialty: 'تحكم وأتمتة',
    fileType: 'lecture',
    url: 'https://t.me/x',
    description: '',
    createdAt: '2026-03-01T00:00:00Z',
  };
  const outScopeLec: Lecture = {
    ...inScopeLec,
    id: 'lo',
    year: 'السنة الخامسة',
    specialty: 'اتصالات',
  };
  assert.equal(canEditOrDeleteLecture(scopedAdmin, inScopeLec), true);
  assert.equal(canEditOrDeleteLecture(scopedAdmin, outScopeLec), false);
  assert.equal(canEditOrDeleteLecture(superAdmin, outScopeLec), true);

  assert.equal(canAddLecture(student, { allowStudentsAddLectures: true }), true);
  assert.equal(canAddLecture(student, { allowStudentsAddLectures: false }), false);
  assert.equal(canAddLecture(scopedAdmin, { allowStudentsAddLectures: false }), true);
  assert.equal(formatAdminScopeSummary(scopedAdmin.adminScope), 'تحكم وأتمتة · السنة الثالثة');

  assert.equal(canEditOrDeletePost(student, samplePosts[0], student), true);
  assert.equal(canEditOrDeletePost(student, samplePosts[2], scopedAdmin), false);
  assert.equal(canEditOrDeletePost(superAdmin, samplePosts[2], scopedAdmin), true);
  assert.equal(
    canEditOrDeleteDonation(scopedAdmin, {
      id: 'd',
      ownerId: 'u1',
      title: 't',
      description: 'd',
      year: 'السنة الأولى',
      specialty: 'ميكانيك',
      category: 'book',
      type: 'free',
      status: 'available',
      createdAt: '2026-01-01T00:00:00Z',
    }),
    false
  );
});

test('sanitizeExternalUrl and detectLinkSourceLabel handle Drive and Telegram links safely', () => {
  assert.equal(sanitizeExternalUrl('drive.google.com/drive/folders/123'), 'https://drive.google.com/drive/folders/123');
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalUrl('http://drive.google.com/file/d/abc'), null);
  assert.equal(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeExternalUrl(''), null);
  assert.equal(detectLinkSourceLabel('https://drive.google.com/file/d/abc'), 'Google Drive');
  assert.equal(detectLinkSourceLabel('https://t.me/alhemak_notes'), 'Telegram');
});

test('buildTelegramUrl and normalizeTelegramHandle sanitize inputs safely', () => {
  assert.equal(buildTelegramUrl('@Eng_Sara99'), 'https://t.me/Eng_Sara99');
  assert.equal(buildTelegramUrl('https://t.me/ahmad_ee'), 'https://t.me/ahmad_ee');
  assert.equal(buildTelegramUrl('@mk'), 'https://t.me/mk');
  assert.equal(buildTelegramUrl('ab'), 'https://t.me/ab');
  assert.equal(buildTelegramUrl('@'), null);
  assert.equal(normalizeTelegramHandle('sara_dev'), '@sara_dev');
});

test('getVisibleNotifications filters broadcasts by year and specialty', () => {
  const list: AppNotification[] = [
    {
      id: 'n1',
      userId: 'u1',
      type: 'comment',
      title: 'تعليق',
      body: 'ب',
      readBy: [],
      createdAt: '2026-03-02T00:00:00Z',
    },
    {
      id: 'n2',
      userId: null,
      targetYear: 'السنة الخامسة',
      targetSpecialty: 'الكل',
      type: 'broadcast',
      title: 'تخرج',
      body: 'مشاريع',
      readBy: [],
      createdAt: '2026-03-03T00:00:00Z',
    },
    {
      id: 'n3',
      userId: null,
      targetYear: 'السنة الثالثة',
      targetSpecialty: 'تحكم وأتمتة',
      type: 'broadcast',
      title: 'مخبر',
      body: 'إعلان',
      readBy: [],
      createdAt: '2026-03-04T00:00:00Z',
    },
  ];
  const visible = getVisibleNotifications(list, student);
  assert.deepEqual(
    visible.map((n) => n.id),
    ['n3', 'n1']
  );
});

test('getNextAcademicYear promotes students sequentially and stops at last tier', () => {
  const years = ['السنة الأولى', 'السنة الثانية', 'السنة الثالثة', 'السنة الرابعة', 'السنة الخامسة', 'خريج'];
  assert.equal(getNextAcademicYear('السنة الثالثة', years), 'السنة الرابعة');
  assert.equal(getNextAcademicYear('خريج', years), 'خريج');
});

test('formatRelativeTimeAr returns clean Arabic timestamps', () => {
  const base = new Date('2026-03-10T12:00:00Z').getTime();
  assert.equal(formatRelativeTimeAr('2026-03-10T11:59:30Z', base), 'الآن');
  assert.equal(formatRelativeTimeAr('2026-03-10T11:45:00Z', base), 'منذ 15 د');
  assert.equal(formatRelativeTimeAr('2026-03-10T09:00:00Z', base), 'منذ 3 س');
  assert.equal(formatRelativeTimeAr('2026-03-09T12:00:00Z', base), 'أمس');
});
