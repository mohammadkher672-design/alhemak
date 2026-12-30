import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ExternalLink,
  FileText,
  FolderOpen,
  GraduationCap,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { AppConfig, Lecture, LectureFileType, UserProfile } from '../types';
import {
  canAddLecture,
  canEditOrDeleteLecture,
  detectLinkSourceLabel,
  filterAndSortLectures,
  formatRelativeTimeAr,
  getLectureFileTypeLabelAr,
  sanitizeExternalUrl,
} from '../utils/logic';
import { ConfirmDialog } from './SharedUI';

interface LecturesArchiveViewProps {
  currentUser: UserProfile;
  usersById: Record<string, UserProfile>;
  lectures: Lecture[];
  config: AppConfig;
  onCreateLecture: (payload: {
    subjectName: string;
    year: string;
    specialty: string;
    fileType: LectureFileType;
    url: string;
    description: string;
  }) => string | null;
  onUpdateLecture: (
    lectureId: string,
    updates: {
      subjectName: string;
      year: string;
      specialty: string;
      fileType: LectureFileType;
      url: string;
      description: string;
    }
  ) => string | null;
  onDeleteLecture: (lectureId: string) => void;
}

export function LecturesArchiveView({
  currentUser,
  usersById,
  lectures,
  config,
  onCreateLecture,
  onUpdateLecture,
  onDeleteLecture,
}: LecturesArchiveViewProps) {
  // Smart Auto-Filter initialized to the student's profile year & specialty
  const [yearFilter, setYearFilter] = useState(currentUser.year);
  const [specFilter, setSpecFilter] = useState(currentUser.specialty);
  const [fileTypeFilter, setFileTypeFilter] = useState<LectureFileType | 'all'>('all');
  const [query, setQuery] = useState('');
  const [isAutoFiltered, setIsAutoFiltered] = useState(true);

  // Sync automatically whenever the student updates year/specialty in their Profile
  useEffect(() => {
    setYearFilter(currentUser.year);
    setSpecFilter(currentUser.specialty);
    setIsAutoFiltered(true);
  }, [currentUser.id, currentUser.year, currentUser.specialty]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<Lecture | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Lecture | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Form states
  const [subjectName, setSubjectName] = useState('');
  const [year, setYear] = useState(currentUser.year);
  const [specialty, setSpecialty] = useState(currentUser.specialty);
  const [fileType, setFileType] = useState<LectureFileType>('lecture');
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');

  const allowedToAdd = canAddLecture(currentUser, config);

  const filteredLectures = useMemo(
    () =>
      filterAndSortLectures(lectures, {
        year: yearFilter,
        specialty: specFilter,
        fileType: fileTypeFilter,
        query,
      }),
    [lectures, yearFilter, specFilter, fileTypeFilter, query]
  );

  const handleShowAll = () => {
    setYearFilter('الكل');
    setSpecFilter('الكل');
    setIsAutoFiltered(false);
  };

  const handleResetToMine = () => {
    setYearFilter(currentUser.year);
    setSpecFilter(currentUser.specialty);
    setFileTypeFilter('all');
    setQuery('');
    setIsAutoFiltered(true);
  };

  const openCreate = () => {
    setEditingItem(null);
    setFormError(null);
    setSubjectName('');
    setYear(currentUser.year);
    setSpecialty(currentUser.specialty);
    setFileType('lecture');
    setUrl('');
    setDescription('');
    setModalOpen(true);
  };

  const openEdit = (lec: Lecture) => {
    setEditingItem(lec);
    setFormError(null);
    setSubjectName(lec.subjectName);
    setYear(lec.year);
    setSpecialty(lec.specialty);
    setFileType(lec.fileType);
    setUrl(lec.url);
    setDescription(lec.description);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const payload = { subjectName, year, specialty, fileType, url, description };
    const err = editingItem
      ? onUpdateLecture(editingItem.id, payload)
      : onCreateLecture(payload);
    if (err) {
      setFormError(err);
      return;
    }
    setModalOpen(false);
  };

  const fileTypeColor = (type: LectureFileType) => {
    if (type === 'lecture') return 'text-[#6D28D9] dark:text-violet-300';
    if (type === 'notes') return 'text-[#10B981]';
    return 'text-[#F59E0B]';
  };

  const fileTypeIcon = (type: LectureFileType) => {
    if (type === 'lecture') return <BookOpen className="w-5 h-5" />;
    if (type === 'notes') return <FileText className="w-5 h-5" />;
    return <GraduationCap className="w-5 h-5" />;
  };

  const matchesProfile =
    yearFilter === currentUser.year && specFilter === currentUser.specialty;

  const isShowingAll = yearFilter === 'الكل' && specFilter === 'الكل';

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100">
            أرشيف المحاضرات والمراجع
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            محاضرات، نوط، وأسئلة دورات بروابط Google Drive و Telegram
          </p>
        </div>

        {allowedToAdd && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#6D28D9] text-white px-4 py-2.5 text-sm font-bold hover:bg-[#5B21B6] transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة محاضرة</span>
          </button>
        )}
      </div>

      {/* Smart Auto-Filter Status Strip */}
      <div className="rounded-2xl bg-[#6D28D9]/[0.06] dark:bg-[#6D28D9]/15 border border-[#6D28D9]/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-slate-100">
          <FolderOpen className="w-5 h-5 text-[#6D28D9] dark:text-violet-300 shrink-0" />
          <span>
            {isShowingAll
              ? 'عرض محاضرات: كل الاختصاصات - كل السنوات'
              : `عرض محاضرات: ${specFilter === 'الكل' ? 'كل الاختصاصات' : specFilter} - ${yearFilter === 'الكل' ? 'كل السنوات' : yearFilter}`}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isShowingAll && (
            <button
              type="button"
              onClick={handleShowAll}
              className="rounded-xl bg-white dark:bg-[#181B25] border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap min-h-[38px]"
            >
              عرض كل الاختصاصات والسنوات
            </button>
          )}
          {(!matchesProfile || !isAutoFiltered) && (
            <button
              type="button"
              onClick={handleResetToMine}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#6D28D9] text-white px-3.5 py-2 text-xs font-bold hover:bg-[#5B21B6] transition-colors whitespace-nowrap min-h-[38px]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>محاضرات سنتي</span>
            </button>
          )}
        </div>
      </div>

      {/* Search + Manual Filters */}
      <div className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث باسم المادة أو الوصف..."
            aria-label="بحث في أرشيف المحاضرات"
            className="w-full rounded-xl bg-slate-50 dark:bg-[#0F1117] border border-slate-200 dark:border-slate-700 pr-10 pl-4 py-2.5 text-sm focus:border-[#6D28D9] focus:outline-none min-h-[44px]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <select
            aria-label="تصفية حسب الاختصاص"
            value={specFilter}
            onChange={(e) => {
              setSpecFilter(e.target.value);
              setIsAutoFiltered(false);
            }}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2 text-xs sm:text-sm focus:border-[#6D28D9] focus:outline-none min-h-[42px]"
          >
            <option value="الكل">كل الاختصاصات</option>
            {config.specialties.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            aria-label="تصفية حسب السنة"
            value={yearFilter}
            onChange={(e) => {
              setYearFilter(e.target.value);
              setIsAutoFiltered(false);
            }}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2 text-xs sm:text-sm focus:border-[#6D28D9] focus:outline-none min-h-[42px]"
          >
            <option value="الكل">كل السنوات</option>
            {config.years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <select
            aria-label="تصفية حسب نوع الملف"
            value={fileTypeFilter}
            onChange={(e) => setFileTypeFilter(e.target.value as LectureFileType | 'all')}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2 text-xs sm:text-sm focus:border-[#6D28D9] focus:outline-none min-h-[42px]"
          >
            <option value="all">كل أنواع الملفات</option>
            <option value="lecture">محاضرة</option>
            <option value="notes">نوطة</option>
            <option value="past_exams">أسئلة دورات</option>
          </select>
        </div>
      </div>

      {/* Results Note when adding is restricted to admins */}
      {!allowedToAdd && (
        <p className="text-xs text-slate-500 dark:text-slate-400 px-1">
          إضافة المحاضرات الجديدة متاحة حالياً للمشرفين فقط حسب إعدادات الكلية.
        </p>
      )}

      {/* Lectures List */}
      {filteredLectures.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-10 text-center space-y-3">
          <p className="text-base font-bold text-slate-800 dark:text-slate-200">
            لا توجد محاضرات مطابقة للفلتر الحالي
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            يمكنك عرض جميع الاختصاصات والسنوات أو إضافة أول محاضرة لهذه المادة.
          </p>
          <div className="flex items-center justify-center gap-2 pt-1">
            {!isShowingAll && (
              <button
                type="button"
                onClick={handleShowAll}
                className="rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 px-4 py-2 text-xs font-bold min-h-[40px]"
              >
                عرض كل الاختصاصات والسنوات
              </button>
            )}
            {allowedToAdd && (
              <button
                type="button"
                onClick={openCreate}
                className="rounded-xl bg-[#6D28D9] text-white px-4 py-2 text-xs font-bold min-h-[40px]"
              >
                إضافة محاضرة الآن
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredLectures.map((lec) => {
            const owner = usersById[lec.ownerId];
            const canModify = canEditOrDeleteLecture(currentUser, lec);
            const sourceLabel = detectLinkSourceLabel(lec.url);
            const safeUrl = sanitizeExternalUrl(lec.url);

            return (
              <article
                key={lec.id}
                className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 shadow-[0_1px_3px_rgba(15,23,42,0.04)] p-4 sm:p-5 flex flex-col"
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 ${fileTypeColor(lec.fileType)}`}
                  >
                    {fileTypeIcon(lec.fileType)}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-xs flex-wrap">
                      <span className={`font-bold ${fileTypeColor(lec.fileType)}`}>
                        {getLectureFileTypeLabelAr(lec.fileType)}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-500 dark:text-slate-400">{sourceLabel}</span>
                      {lec.editedAt && (
                        <>
                          <span className="text-slate-400">·</span>
                          <span className="font-semibold text-slate-600 dark:text-slate-300">
                            معدّل
                          </span>
                        </>
                      )}
                    </div>
                    <h2 className="mt-0.5 text-base font-extrabold text-slate-900 dark:text-slate-100 leading-snug">
                      {lec.subjectName}
                    </h2>
                  </div>
                </div>

                {lec.description && (
                  <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3">
                    {lec.description}
                  </p>
                )}

                <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2 flex-wrap mt-auto">
                  <span>
                    {lec.specialty} · {lec.year}
                  </span>
                  <span className="tabular-nums">
                    {owner?.fullName ?? 'طالب'} · {formatRelativeTimeAr(lec.createdAt)}
                  </span>
                </div>

                <div className="mt-3 flex items-center gap-2">
                  <a
                    href={safeUrl ?? '#'}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    aria-disabled={!safeUrl}
                    onClick={(e) => {
                      if (!safeUrl) e.preventDefault();
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#6D28D9]/10 text-[#6D28D9] dark:bg-[#6D28D9]/25 dark:text-violet-200 py-2.5 px-3 text-xs sm:text-sm font-bold hover:bg-[#6D28D9]/20 transition-colors min-h-[42px]"
                  >
                    <ExternalLink className="w-4 h-4 shrink-0" />
                    <span>فتح عبر {sourceLabel}</span>
                  </a>

                  {canModify && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEdit(lec)}
                        aria-label={`تعديل ${lec.subjectName}`}
                        className="p-2.5 rounded-xl text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors min-h-[42px] min-w-[42px] flex items-center justify-center"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(lec)}
                        aria-label={`حذف ${lec.subjectName}`}
                        className="p-2.5 rounded-xl text-[#EF4444] bg-red-50 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/60 transition-colors min-h-[42px] min-w-[42px] flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Lecture Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-end md:items-center justify-center bg-black/50 p-0 md:p-4 animate-fade-in"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSave}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl md:rounded-2xl bg-white dark:bg-[#181B25] p-5 sm:p-6 shadow-xl space-y-3.5 animate-sheet-up"
          >
            <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto md:hidden" />
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                {editingItem ? 'تعديل المحاضرة' : 'إضافة محاضرة أو مرجع'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="إغلاق"
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[44px] min-w-[44px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <p
                role="alert"
                className="rounded-xl bg-red-50 dark:bg-red-950/40 text-[#EF4444] px-3 py-2 text-xs font-semibold"
              >
                {formError}
              </p>
            )}

            <div>
              <label
                htmlFor="lec-subject"
                className="block text-sm font-semibold mb-1"
              >
                اسم المادة
              </label>
              <input
                id="lec-subject"
                type="text"
                required
                value={subjectName}
                onChange={(e) => setSubjectName(e.target.value)}
                placeholder="مثال: دارات كهربائية 2"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3.5 py-2.5 text-sm focus:border-[#6D28D9] focus:outline-none min-h-[44px]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="lec-spec" className="block text-sm font-semibold mb-1">
                  الاختصاص
                </label>
                <select
                  id="lec-spec"
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2.5 text-sm min-h-[44px]"
                >
                  {config.specialties.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="lec-year" className="block text-sm font-semibold mb-1">
                  السنة الدراسية
                </label>
                <select
                  id="lec-year"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2.5 text-sm min-h-[44px]"
                >
                  {config.years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="lec-type" className="block text-sm font-semibold mb-1">
                نوع الملف
              </label>
              <select
                id="lec-type"
                value={fileType}
                onChange={(e) => setFileType(e.target.value as LectureFileType)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2.5 text-sm min-h-[44px]"
              >
                <option value="lecture">محاضرة</option>
                <option value="notes">نوطة</option>
                <option value="past_exams">أسئلة دورات</option>
              </select>
            </div>

            <div>
              <label htmlFor="lec-url" className="block text-sm font-semibold mb-1">
                رابط Google Drive أو Telegram
              </label>
              <input
                id="lec-url"
                type="text"
                required
                dir="ltr"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://drive.google.com/... أو https://t.me/..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3.5 py-2.5 text-sm text-left focus:border-[#6D28D9] focus:outline-none min-h-[44px]"
              />
            </div>

            <div>
              <label htmlFor="lec-desc" className="block text-sm font-semibold mb-1">
                وصف قصير
              </label>
              <textarea
                id="lec-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="مثال: يشمل المحاضرات من 1 إلى 10 مع حلول التمارين..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3.5 py-2.5 text-sm focus:border-[#6D28D9] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              className="w-full rounded-xl bg-[#6D28D9] text-white py-3 text-sm font-bold hover:bg-[#5B21B6] transition-colors min-h-[48px]"
            >
              {editingItem ? 'حفظ التعديلات' : 'إضافة إلى الأرشيف'}
            </button>
          </form>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={!!deleteTarget}
        title="حذف المحاضرة نهائياً؟"
        message={`هل أنت متأكد من حذف "${deleteTarget?.subjectName ?? ''}" من أرشيف المحاضرات؟`}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteLecture(deleteTarget.id);
            setDeleteTarget(null);
          }
        }}
      />
    </div>
  );
}
