import { useMemo, useState } from 'react';
import {
  BadgeCheck,
  Flag,
  Image as ImageIcon,
  Lock,
  MessageCircle,
  Pencil,
  Pin,
  Plus,
  Search,
  Send,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import type { AppConfig, Post, ReportTargetType, UserProfile } from '../types';
import {
  canEditOrDeletePost,
  canManageContent,
  filterAndSortPosts,
  formatRelativeTimeAr,
  isWithinAdminScope,
} from '../utils/logic';
import { compressImageToWebP } from '../utils/imageCompressor';
import { ConfirmDialog, ReportModal, SafeImage } from './SharedUI';

interface FeedViewProps {
  currentUser: UserProfile;
  usersById: Record<string, UserProfile>;
  posts: Post[];
  config: AppConfig;
  onCreatePost: (payload: { tag: string; content: string; images: string[] }) => void;
  onUpdatePost: (postId: string, updates: { content: string; tag: string; images: string[] }) => void;
  onDeletePost: (postId: string) => void;
  onToggleLike: (postId: string) => void;
  onTogglePin: (postId: string) => void;
  onToggleLock: (postId: string) => void;
  onAddComment: (payload: { postId: string; content: string; imageUrl?: string }) => void;
  onDeleteComment: (postId: string, commentId: string) => void;
  onReport: (payload: {
    targetType: ReportTargetType;
    targetId: string;
    parentPostId?: string;
    previewText: string;
    reason: string;
  }) => void;
}

export function FeedView({
  currentUser,
  usersById,
  posts,
  config,
  onCreatePost,
  onUpdatePost,
  onDeletePost,
  onToggleLike,
  onTogglePin,
  onToggleLock,
  onAddComment,
  onDeleteComment,
  onReport,
}: FeedViewProps) {
  const [activeTag, setActiveTag] = useState<string>('الكل');
  const [searchQuery, setSearchQuery] = useState('');
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<Post | null>(null);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Post | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    targetType: ReportTargetType;
    targetId: string;
    parentPostId?: string;
    previewText: string;
  } | null>(null);

  // Composer form
  const [draftTag, setDraftTag] = useState(config.postTags[0] ?? 'أسئلة دراسية');
  const [draftContent, setDraftContent] = useState('');
  const [draftImages, setDraftImages] = useState<string[]>([]);
  const [compressing, setCompressing] = useState(false);

  // Comment form
  const [commentText, setCommentText] = useState('');
  const [commentImage, setCommentImage] = useState<string | undefined>();
  const [commentCompressing, setCommentCompressing] = useState(false);

  const tags = useMemo(() => ['الكل', ...config.postTags], [config.postTags]);
  const filteredPosts = useMemo(
    () =>
      filterAndSortPosts(posts, {
        tag: activeTag,
        query: searchQuery,
        usersById,
      }),
    [posts, activeTag, searchQuery, usersById]
  );

  const activePost = useMemo(
    () => posts.find((p) => p.id === selectedPostId) ?? null,
    [posts, selectedPostId]
  );

  const openCreateModal = () => {
    setEditingPost(null);
    setDraftTag(activeTag !== 'الكل' ? activeTag : config.postTags[0] ?? 'أسئلة دراسية');
    setDraftContent('');
    setDraftImages([]);
    setComposerOpen(true);
  };

  const openEditModal = (post: Post) => {
    setEditingPost(post);
    setDraftTag(post.tag);
    setDraftContent(post.content);
    setDraftImages(post.images);
    setComposerOpen(true);
  };

  const handlePostImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, 3 - draftImages.length);
    if (!files.length) return;
    setCompressing(true);
    try {
      const results = await Promise.all(files.map((f) => compressImageToWebP(f)));
      setDraftImages((prev) => [...prev, ...results.map((r) => r.dataUrl)].slice(0, 3));
    } finally {
      setCompressing(false);
      e.target.value = '';
    }
  };

  const handleSavePost = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftContent.trim()) return;
    if (editingPost) {
      onUpdatePost(editingPost.id, {
        tag: draftTag,
        content: draftContent,
        images: draftImages,
      });
    } else {
      onCreatePost({
        tag: draftTag,
        content: draftContent,
        images: draftImages,
      });
    }
    setComposerOpen(false);
  };

  const handleCommentImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCommentCompressing(true);
    try {
      const res = await compressImageToWebP(file);
      setCommentImage(res.dataUrl);
    } finally {
      setCommentCompressing(false);
      e.target.value = '';
    }
  };

  const handleSendComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePost || (!commentText.trim() && !commentImage)) return;
    onAddComment({
      postId: activePost.id,
      content: commentText,
      imageUrl: commentImage,
    });
    setCommentText('');
    setCommentImage(undefined);
  };

  const isAdminModerator = canManageContent(currentUser);

  return (
    <div className="space-y-4">
      {/* Header & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100">
            مجتمع الهمك
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            نقاشات، إعلانات، وأسئلة دراسية بين طلاب الكلية
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="hidden sm:inline-flex items-center gap-2 rounded-xl bg-[#6D28D9] text-white px-4 py-2.5 text-sm font-bold hover:bg-[#5B21B6] transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
        >
          <Plus className="w-4 h-4" />
          <span>منشور جديد</span>
        </button>
      </div>

      {/* Quick Search */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="ابحث في المنشورات، الأسئلة، أو أسماء الطلاب..."
          aria-label="بحث في المنشورات"
          className="w-full rounded-xl bg-white dark:bg-[#181B25] border border-slate-200/80 dark:border-slate-800 pr-10 pl-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#6D28D9] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/20 min-h-[44px]"
        />
      </div>

      {/* Tag Filters */}
      <div
        className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1"
        role="tablist"
        aria-label="تصنيفات المنشورات"
      >
        {tags.map((tag) => {
          const active = activeTag === tag;
          return (
            <button
              key={tag}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTag(tag)}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-colors min-h-[40px] ${
                active
                  ? 'bg-[#6D28D9] text-white shadow-sm'
                  : 'bg-white dark:bg-[#181B25] text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {tag}
            </button>
          );
        })}
      </div>

      {/* Posts List */}
      {filteredPosts.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-10 text-center">
          <p className="text-base font-bold text-slate-800 dark:text-slate-200">
            لا توجد منشورات مطابقة
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            جرّب تغيير الوسم أو كلمات البحث، أو شارك أول منشور في هذا القسم.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredPosts.map((post) => {
            const author = usersById[post.authorId];
            const isLiked = post.likedBy.includes(currentUser.id);
            const canModify = canEditOrDeletePost(currentUser, post, author);
            const canModerateThisPost =
              isAdminModerator &&
              (author
                ? isWithinAdminScope(currentUser, {
                    year: author.year,
                    specialty: author.specialty,
                  })
                : currentUser.role === 'super_admin');

            return (
              <article
                key={post.id}
                className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 shadow-[0_1px_3px_rgba(15,23,42,0.04)] p-4 sm:p-5 transition-colors"
              >
                {/* Author Header (clean unboxed metadata) */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm sm:text-[15px] font-bold text-slate-900 dark:text-slate-100">
                        {author?.fullName ?? 'طالب محذوف'}
                      </span>
                      {author?.verificationStatus === 'approved' && (
                        <BadgeCheck
                          className="w-4 h-4 text-[#6D28D9] dark:text-violet-400 shrink-0"
                          aria-label="حساب موثّق"
                        />
                      )}
                      {author?.badge && (
                        <span className="text-xs font-semibold text-[#6D28D9] dark:text-violet-300">
                          · {author.badge}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 flex-wrap text-xs text-slate-500 dark:text-slate-400">
                      <span>{author?.year ?? '—'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{author?.specialty ?? '—'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatRelativeTimeAr(post.createdAt)}</span>
                      {post.editedAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-slate-600 dark:text-slate-300">
                            معدّل
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Right meta: Tag + Pin/Lock markers */}
                  <div className="flex items-center gap-2 shrink-0 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {post.isPinned && (
                      <span className="inline-flex items-center gap-1 text-[#6D28D9] dark:text-violet-300">
                        <Pin className="w-3.5 h-3.5" />
                        <span>مثبّت</span>
                      </span>
                    )}
                    {post.commentsLocked && (
                      <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                        <Lock className="w-3.5 h-3.5" />
                        <span>مغلق</span>
                      </span>
                    )}
                    <span className="text-xs font-bold text-[#6D28D9] dark:text-violet-300">
                      {post.tag}
                    </span>
                  </div>
                </div>

                {/* Body Content */}
                <p className="mt-3.5 text-sm sm:text-[15px] text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                  {post.content}
                </p>

                {/* Post Images (up to 3) */}
                {post.images.length > 0 && (
                  <div
                    className={`mt-3.5 grid gap-2 ${
                      post.images.length === 1
                        ? 'grid-cols-1'
                        : post.images.length === 2
                          ? 'grid-cols-2'
                          : 'grid-cols-2 sm:grid-cols-3'
                    }`}
                  >
                    {post.images.map((src, idx) => (
                      <SafeImage
                        key={idx}
                        src={src}
                        alt={`صورة مرفقة ${idx + 1} بمنشور ${author?.fullName ?? ''}`}
                        className={`w-full object-cover rounded-xl ${
                          post.images.length === 1 ? 'max-h-80' : 'h-44'
                        }`}
                      />
                    ))}
                  </div>
                )}

                {/* Action Row */}
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onToggleLike(post.id)}
                      aria-pressed={isLiked}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold transition-colors min-h-[40px] ${
                        isLiked
                          ? 'bg-[#6D28D9]/10 text-[#6D28D9] dark:bg-[#6D28D9]/25 dark:text-violet-300'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <ThumbsUp className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                      <span>أفادني</span>
                      <span className="tabular-nums">({post.likedBy.length})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedPostId(post.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors min-h-[40px]"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>التعليقات</span>
                      <span className="tabular-nums">({post.comments.length})</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    {canModerateThisPost && (
                      <>
                        <button
                          type="button"
                          onClick={() => onTogglePin(post.id)}
                          aria-label={post.isPinned ? 'إلغاء تثبيت المنشور' : 'تثبيت المنشور'}
                          title={post.isPinned ? 'إلغاء التثبيت' : 'تثبيت المنشور'}
                          className={`p-2 rounded-lg transition-colors min-h-[38px] min-w-[38px] flex items-center justify-center ${
                            post.isPinned
                              ? 'text-[#6D28D9] bg-[#6D28D9]/10'
                              : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Pin className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleLock(post.id)}
                          aria-label={post.commentsLocked ? 'فتح التعليقات' : 'قفل التعليقات'}
                          title={post.commentsLocked ? 'فتح التعليقات' : 'قفل التعليقات'}
                          className={`p-2 rounded-lg transition-colors min-h-[38px] min-w-[38px] flex items-center justify-center ${
                            post.commentsLocked
                              ? 'text-amber-600 bg-amber-50 dark:bg-amber-950/40'
                              : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Lock className="w-4 h-4" />
                        </button>
                      </>
                    )}

                    {canModify && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(post)}
                          aria-label="تعديل المنشور"
                          className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors min-h-[38px] min-w-[38px] flex items-center justify-center"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(post)}
                          aria-label="حذف المنشور"
                          className="p-2 rounded-lg text-[#EF4444] hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors min-h-[38px] min-w-[38px] flex items-center justify-center"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        setReportTarget({
                          targetType: 'post',
                          targetId: post.id,
                          previewText: post.content,
                        })
                      }
                      aria-label="إبلاغ عن المنشور"
                      className="p-2 rounded-lg text-slate-400 hover:text-[#EF4444] hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors min-h-[38px] min-w-[38px] flex items-center justify-center"
                    >
                      <Flag className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Mobile Floating Action Button (+) */}
      <button
        type="button"
        onClick={openCreateModal}
        aria-label="إنشاء منشور جديد"
        className="sm:hidden fixed bottom-20 left-5 z-30 w-14 h-14 rounded-2xl bg-[#6D28D9] text-white shadow-lg shadow-[#6D28D9]/30 flex items-center justify-center active:scale-95 transition-transform"
      >
        <Plus className="w-6 h-6" />
      </button>

      {/* Post Create / Edit Modal */}
      {composerOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-end md:items-center justify-center bg-black/50 p-0 md:p-4 animate-fade-in"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSavePost}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl md:rounded-2xl bg-white dark:bg-[#181B25] p-5 sm:p-6 shadow-xl animate-sheet-up"
          >
            <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mb-3 md:hidden" />
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                {editingPost ? 'تعديل المنشور' : 'منشور جديد'}
              </h2>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                aria-label="إغلاق"
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[44px] min-w-[44px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mb-4">
              <label
                htmlFor="post-tag"
                className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                تصنيف المنشور
              </label>
              <select
                id="post-tag"
                value={draftTag}
                onChange={(e) => setDraftTag(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3.5 py-2.5 text-sm focus:border-[#6D28D9] focus:outline-none min-h-[44px]"
              >
                {config.postTags.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div className="mb-4">
              <label
                htmlFor="post-content"
                className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                نص المنشور
              </label>
              <textarea
                id="post-content"
                required
                rows={5}
                value={draftContent}
                onChange={(e) => setDraftContent(e.target.value)}
                placeholder="اكتب سؤالك الدراسي، إعلانك، أو تفاصيل مشروعك..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3.5 py-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#6D28D9] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/20"
              />
            </div>

            {draftImages.length > 0 && (
              <div className="grid grid-cols-3 gap-2 mb-4">
                {draftImages.map((src, idx) => (
                  <div key={idx} className="relative">
                    <SafeImage
                      src={src}
                      alt={`معاينة صورة ${idx + 1}`}
                      className="w-full h-24 object-cover rounded-xl"
                    />
                    <button
                      type="button"
                      onClick={() => setDraftImages((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`إزالة الصورة ${idx + 1}`}
                      className="absolute top-1 left-1 w-7 h-7 rounded-full bg-black/70 text-white flex items-center justify-center"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-2">
              {draftImages.length < 3 ? (
                <label className="inline-flex items-center gap-2 rounded-xl bg-slate-100 dark:bg-slate-800 px-3.5 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors min-h-[44px]">
                  <ImageIcon className="w-4 h-4 text-[#6D28D9]" />
                  <span>{compressing ? 'جارٍ الضغط...' : `إرفاق صور (${draftImages.length}/3)`}</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handlePostImages}
                    className="sr-only"
                  />
                </label>
              ) : (
                <span className="text-xs text-slate-500">وصلت للحد الأقصى (3 صور)</span>
              )}

              <button
                type="submit"
                disabled={compressing || !draftContent.trim()}
                className="rounded-xl bg-[#6D28D9] text-white px-6 py-2.5 text-sm font-bold hover:bg-[#5B21B6] disabled:opacity-60 transition-colors min-h-[44px]"
              >
                {editingPost ? 'حفظ التعديلات' : 'نشر'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Comments Sheet / Modal */}
      {activePost && (
        <div
          className="fixed inset-0 z-[60] flex items-end md:items-center justify-center bg-black/50 p-0 md:p-4 animate-fade-in"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-t-3xl md:rounded-2xl bg-white dark:bg-[#181B25] shadow-xl animate-sheet-up">
            <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                التعليقات ({activePost.comments.length})
              </h2>
              <button
                type="button"
                onClick={() => {
                  setSelectedPostId(null);
                  setCommentText('');
                  setCommentImage(undefined);
                }}
                aria-label="إغلاق التعليقات"
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[44px] min-w-[44px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {activePost.comments.length === 0 ? (
                <p className="text-sm text-center text-slate-500 dark:text-slate-400 py-8">
                  لا توجد تعليقات بعد. كن أول من يشارك الحل أو الرأي!
                </p>
              ) : (
                activePost.comments.map((c) => {
                  const cAuthor = usersById[c.authorId];
                  const canDeleteC = c.authorId === currentUser.id || isAdminModerator;
                  return (
                    <div
                      key={c.id}
                      className="pb-4 border-b border-slate-100 dark:border-slate-800 last:border-b-0 last:pb-0"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                            <span>{cAuthor?.fullName ?? 'طالب'}</span>
                            <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                              · {formatRelativeTimeAr(c.createdAt)}
                            </span>
                          </div>
                          {c.content && (
                            <p className="mt-1 text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                              {c.content}
                            </p>
                          )}
                          {c.imageUrl && (
                            <SafeImage
                              src={c.imageUrl}
                              alt="صورة مرفقة في التعليق"
                              className="mt-2 max-h-56 w-auto rounded-xl object-cover"
                            />
                          )}
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setReportTarget({
                                targetType: 'comment',
                                targetId: c.id,
                                parentPostId: activePost.id,
                                previewText: c.content || 'صورة مرفقة في تعليق',
                              })
                            }
                            aria-label="إبلاغ عن التعليق"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-[#EF4444]"
                          >
                            <Flag className="w-3.5 h-3.5" />
                          </button>
                          {canDeleteC && (
                            <button
                              type="button"
                              onClick={() => onDeleteComment(activePost.id, c.id)}
                              aria-label="حذف التعليق"
                              className="p-1.5 rounded-lg text-[#EF4444] hover:bg-red-50 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {activePost.commentsLocked && !isAdminModerator ? (
              <div className="p-4 border-t border-slate-100 dark:border-slate-800 text-center text-sm font-semibold text-amber-600 dark:text-amber-400">
                تم إغلاق التعليقات على هذا المنشور من قبل المشرفين.
              </div>
            ) : (
              <form
                onSubmit={handleSendComment}
                className="p-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5"
              >
                {commentImage && (
                  <div className="relative inline-block">
                    <SafeImage
                      src={commentImage}
                      alt="معاينة صورة التعليق"
                      className="h-20 w-auto rounded-lg object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setCommentImage(undefined)}
                      aria-label="إزالة صورة التعليق"
                      className="absolute -top-2 -left-2 w-6 h-6 rounded-full bg-black/75 text-white flex items-center justify-center"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <label
                    title="إرفاق صورة واحدة (حل مسألة أو مخطط دارة)"
                    className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0"
                  >
                    <ImageIcon className="w-5 h-5" />
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleCommentImage}
                      className="sr-only"
                    />
                  </label>
                  <input
                    type="text"
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder={
                      commentCompressing ? 'جارٍ ضغط الصورة...' : 'اكتب تعليقك أو أرفق مخطط الحل...'
                    }
                    className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3.5 py-2.5 text-sm focus:border-[#6D28D9] focus:outline-none min-h-[44px]"
                  />
                  <button
                    type="submit"
                    disabled={commentCompressing || (!commentText.trim() && !commentImage)}
                    aria-label="إرسال التعليق"
                    className="p-2.5 rounded-xl bg-[#6D28D9] text-white hover:bg-[#5B21B6] disabled:opacity-50 min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0"
                  >
                    <Send className="w-4 h-4 rotate-180" />
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={!!deleteTarget}
        title="حذف المنشور نهائياً؟"
        message="لا يمكن التراجع عن هذه العملية بعد تأكيد الحذف، وسيتم حذف جميع التعليقات المرتبطة."
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeletePost(deleteTarget.id);
            setDeleteTarget(null);
          }
        }}
      />

      {/* Report Modal */}
      <ReportModal
        open={!!reportTarget}
        targetType={reportTarget?.targetType ?? 'post'}
        previewText={reportTarget?.previewText ?? ''}
        onClose={() => setReportTarget(null)}
        onSubmit={(reason) => {
          if (reportTarget) {
            onReport({ ...reportTarget, reason });
            setReportTarget(null);
          }
        }}
      />
    </div>
  );
}
