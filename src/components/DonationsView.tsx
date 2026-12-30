import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Image as ImageIcon,
  Pencil,
  Plus,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppConfig,
  Donation,
  DonationCategory,
  DonationType,
  UserProfile,
} from '../types';
import {
  buildTelegramUrl,
  canEditOrDeleteDonation,
  filterAndSortDonations,
  formatRelativeTimeAr,
  getCategoryLabelAr,
  getDonationTypeLabelAr,
} from '../utils/logic';
import { compressImageToWebP } from '../utils/imageCompressor';
import { ConfirmDialog, SafeImage } from './SharedUI';

interface DonationsViewProps {
  currentUser: UserProfile;
  usersById: Record<string, UserProfile>;
  donations: Donation[];
  config: AppConfig;
  onCreateDonation: (payload: {
    title: string;
    description: string;
    year: string;
    specialty: string;
    category: DonationCategory;
    type: DonationType;
    priceNote?: string;
    imageUrl?: string;
    telegram?: string;
  }) => void;
  onUpdateDonation: (
    donationId: string,
    updates: Partial<
      Pick<
        Donation,
        'title' | 'description' | 'year' | 'specialty' | 'category' | 'type' | 'priceNote' | 'telegram' | 'imageUrl'
      >
    >
  ) => void;
  onToggleStatus: (donationId: string) => void;
  onDeleteDonation: (donationId: string) => void;
}

export function DonationsView({
  currentUser,
  usersById,
  donations,
  config,
  onCreateDonation,
  onUpdateDonation,
  onToggleStatus,
  onDeleteDonation,
}: DonationsViewProps) {
  const [yearFilter, setYearFilter] = useState('الكل');
  const [specFilter, setSpecFilter] = useState('الكل');
  const [catFilter, setCatFilter] = useState<DonationCategory | 'all'>('all');
  const [typeFilter, setTypeFilter] = useState<DonationType | 'all'>('all');
  const [query, setQuery] = useState('');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<Donation | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Donation | null>(null);

  // Form states
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [year, setYear] = useState(currentUser.year);
  const [specialty, setSpecialty] = useState(currentUser.specialty);
  const [category, setCategory] = useState<DonationCategory>('book');
  const [type, setType] = useState<DonationType>('free');
  const [priceNote, setPriceNote] = useState('');
  const [telegram, setTelegram] = useState(currentUser.telegram ?? '');
  const [imageUrl, setImageUrl] = useState<string | undefined>();
  const [compressing, setCompressing] = useState(false);

  const filtered = useMemo(
    () =>
      filterAndSortDonations(donations, {
        year: yearFilter,
        specialty: specFilter,
        category: catFilter,
        type: typeFilter,
        query,
      }),
    [donations, yearFilter, specFilter, catFilter, typeFilter, query]
  );

  const selectedItem = useMemo(
    () => donations.find((d) => d.id === selectedId) ?? null,
    [donations, selectedId]
  );

  const openCreate = () => {
    setEditingItem(null);
    setTitle('');
    setDescription('');
    setYear(currentUser.year);
    setSpecialty(currentUser.specialty);
    setCategory('book');
    setType('free');
    setPriceNote('');
    setTelegram(currentUser.telegram ?? '');
    setImageUrl(undefined);
    setModalOpen(true);
  };

  const openEdit = (item: Donation) => {
    setEditingItem(item);
    setTitle(item.title);
    setDescription(item.description);
    setYear(item.year);
    setSpecialty(item.specialty);
    setCategory(item.category);
    setType(item.type);
    setPriceNote(item.priceNote ?? '');
    setTelegram(item.telegram ?? '');
    setImageUrl(item.imageUrl);
    setModalOpen(true);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressing(true);
    try {
      const res = await compressImageToWebP(file);
      setImageUrl(res.dataUrl);
    } finally {
      setCompressing(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) return;
    if (editingItem) {
      onUpdateDonation(editingItem.id, {
        title,
        description,
        year,
        specialty,
        category,
        type,
        priceNote: type === 'nominal' ? priceNote : undefined,
        telegram,
        imageUrl,
      });
    } else {
      onCreateDonation({
        title,
        description,
        year,
        specialty,
        category,
        type,
        priceNote: type === 'nominal' ? priceNote : undefined,
        telegram,
        imageUrl,
      });
    }
    setModalOpen(false);
  };

  const typeStyle = (t: DonationType) => {
    if (t === 'free') return 'text-[#10B981]';
    if (t === 'exchange') return 'text-[#F59E0B]';
    return 'text-[#6D28D9] dark:text-violet-300';
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100">
            التبرعات وتبادل المراجع
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            كتب، نوط، وقطع إلكترونية ومخبرية بين طلاب الهمك
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#6D28D9] text-white px-4 py-2.5 text-sm font-bold hover:bg-[#5B21B6] transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة غرض</span>
        </button>
      </div>

      {/* Smart Filters */}
      <div className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث باسم الكتاب، المادة، أو القطعة الإلكترونية..."
            aria-label="بحث في التبرعات"
            className="w-full rounded-xl bg-slate-50 dark:bg-[#0F1117] border border-slate-200 dark:border-slate-700 pr-10 pl-4 py-2.5 text-sm focus:border-[#6D28D9] focus:outline-none min-h-[44px]"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <select
            aria-label="تصفية حسب السنة"
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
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
            aria-label="تصفية حسب الاختصاص"
            value={specFilter}
            onChange={(e) => setSpecFilter(e.target.value)}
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
            aria-label="تصفية حسب الفئة"
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value as DonationCategory | 'all')}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2 text-xs sm:text-sm focus:border-[#6D28D9] focus:outline-none min-h-[42px]"
          >
            <option value="all">كل الفئات</option>
            <option value="book">كتاب</option>
            <option value="notes">نوطة ومراجع</option>
            <option value="electronics">قطع إلكترونية ومخبر</option>
          </select>

          <select
            aria-label="تصفية حسب النوع"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as DonationType | 'all')}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2 text-xs sm:text-sm focus:border-[#6D28D9] focus:outline-none min-h-[42px]"
          >
            <option value="all">كل الأنواع</option>
            <option value="free">تبرع مجاني</option>
            <option value="exchange">تبادل</option>
            <option value="nominal">سعر رمزي</option>
          </select>
        </div>
      </div>

      {/* Cards Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-10 text-center">
          <p className="text-base font-bold text-slate-800 dark:text-slate-200">
            لا توجد أغراض مطابقة للفلاتر الحالية
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            حاول إزالة بعض الفلاتر أو أضف كتاباً أو قطعة لم تعد بحاجتها.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((item) => {
            const owner = usersById[item.ownerId];
            const isCompleted = item.status === 'completed';
            return (
              <article
                key={item.id}
                className={`rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden flex flex-col ${
                  isCompleted ? 'opacity-75' : ''
                }`}
              >
                {item.imageUrl ? (
                  <button
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className="block w-full text-right"
                  >
                    <SafeImage
                      src={item.imageUrl}
                      alt={item.title}
                      className="w-full h-44 object-cover"
                    />
                  </button>
                ) : null}

                <div className="p-4 sm:p-5 flex-1 flex flex-col">
                  {/* Quiet 1-line metadata */}
                  <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                    <span className={`font-bold ${typeStyle(item.type)}`}>
                      {getDonationTypeLabelAr(item.type)}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {isCompleted ? 'تم التسليم' : getCategoryLabelAr(item.category)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className="text-right hover:text-[#6D28D9] dark:hover:text-violet-300 transition-colors"
                  >
                    <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100 line-clamp-2">
                      {item.title}
                    </h2>
                  </button>

                  <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                    {item.description}
                  </p>

                  <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 mt-auto">
                    <span>
                      {item.year} · {item.specialty}
                    </span>
                    <span className="tabular-nums">
                      {owner?.fullName ?? 'طالب'} · {formatRelativeTimeAr(item.createdAt)}
                    </span>
                  </div>

                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className="flex-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 py-2.5 text-xs sm:text-sm font-bold hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors min-h-[42px]"
                    >
                      عرض التفاصيل
                    </button>
                    {canEditOrDeleteDonation(currentUser, item) && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(item)}
                        aria-label={`حذف ${item.title}`}
                        className="p-2.5 rounded-xl text-[#EF4444] bg-red-50 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/60 transition-colors min-h-[42px] min-w-[42px] flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Detail Modal */}
      {selectedItem && (() => {
        const owner = usersById[selectedItem.ownerId];
        // Prefer the donation-specific handle, falling back to the owner's profile handle.
        const tgUrl = buildTelegramUrl(selectedItem.telegram) ?? buildTelegramUrl(owner?.telegram);
        const canModify = canEditOrDeleteDonation(currentUser, selectedItem);
        const isCompleted = selectedItem.status === 'completed';

        return (
          <div
            className="fixed inset-0 z-[60] flex items-end md:items-center justify-center bg-black/50 p-0 md:p-4 animate-fade-in"
            role="dialog"
            aria-modal="true"
          >
            <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl md:rounded-2xl bg-white dark:bg-[#181B25] shadow-xl animate-sheet-up">
              {selectedItem.imageUrl && (
                <SafeImage
                  src={selectedItem.imageUrl}
                  alt={selectedItem.title}
                  className="w-full h-56 object-cover"
                />
              )}

              <div className="p-5 sm:p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-bold mb-1">
                      <span className={typeStyle(selectedItem.type)}>
                        {getDonationTypeLabelAr(selectedItem.type)}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-600 dark:text-slate-300">
                        {getCategoryLabelAr(selectedItem.category)}
                      </span>
                      {isCompleted && (
                        <>
                          <span className="text-slate-400">·</span>
                          <span className="text-[#10B981]">تم التسليم / مكتمل</span>
                        </>
                      )}
                    </div>
                    <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                      {selectedItem.title}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    aria-label="إغلاق التفاصيل"
                    className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                  {selectedItem.description}
                </p>

                {selectedItem.priceNote && (
                  <p className="text-sm font-semibold text-[#6D28D9] dark:text-violet-300">
                    ملاحظة السعر الرمزي: {selectedItem.priceNote}
                  </p>
                )}

                <div className="rounded-xl bg-slate-50 dark:bg-[#0F1117] p-3.5 text-sm space-y-1 text-slate-700 dark:text-slate-300">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">صاحب الغرض: </span>
                    <span className="font-bold">{owner?.fullName ?? 'طالب'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">الفئة المستهدفة: </span>
                    <span>{selectedItem.year} · {selectedItem.specialty}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">تاريخ النشر: </span>
                    <span className="tabular-nums">{formatRelativeTimeAr(selectedItem.createdAt)}</span>
                  </div>
                </div>

                {tgUrl && !isCompleted ? (
                  <a
                    href={tgUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#6D28D9] text-white py-3 text-sm font-bold hover:bg-[#5B21B6] transition-colors min-h-[48px]"
                  >
                    <Send className="w-4 h-4 rotate-180" />
                    <span>تواصل مع صاحب الغرض</span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                  </a>
                ) : (
                  <div className="text-center text-xs text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 rounded-xl py-2.5">
                    {isCompleted
                      ? 'تم تسليم هذا الغرض وإغلاق الإعلان.'
                      : 'لم يضف صاحب الغرض معرّف تليغرام بعد.'}
                  </div>
                )}

                {canModify && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => onToggleStatus(selectedItem.id)}
                      className="flex items-center justify-center gap-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-[#10B981] py-2.5 px-2 text-xs font-bold hover:bg-emerald-100 dark:hover:bg-emerald-950/70 transition-colors min-h-[42px]"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{isCompleted ? 'إعادة فتح' : 'تم التسليم'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(null);
                        openEdit(selectedItem);
                      }}
                      className="flex items-center justify-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 py-2.5 px-2 text-xs font-bold hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors min-h-[42px]"
                    >
                      <Pencil className="w-3.5 h-3.5 shrink-0" />
                      <span>تعديل</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(selectedItem)}
                      className="flex items-center justify-center gap-1 rounded-xl bg-red-50 dark:bg-red-950/40 text-[#EF4444] py-2.5 px-2 text-xs font-bold hover:bg-red-100 dark:hover:bg-red-950/70 transition-colors min-h-[42px]"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>حذف</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Create / Edit Donation Modal */}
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
                {editingItem ? 'تعديل إعلان التبرع' : 'إضافة غرض للتبرع أو التبادل'}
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

            <div>
              <label className="block text-sm font-semibold mb-1">اسم الغرض / الكتاب</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: نوطة تحليل دارات + لوحة Arduino"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3.5 py-2.5 text-sm focus:border-[#6D28D9] focus:outline-none min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold mb-1">الوصف والحالة</label>
              <textarea
                required
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="اذكر تفاصيل الحالة وطريقة التسليم داخل الكلية..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3.5 py-2.5 text-sm focus:border-[#6D28D9] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-semibold mb-1">الفئة</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as DonationCategory)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2.5 text-sm min-h-[44px]"
                >
                  <option value="book">كتاب</option>
                  <option value="notes">نوطة ومراجع</option>
                  <option value="electronics">قطع إلكترونية ومخبر</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold mb-1">النوع</label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as DonationType)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2.5 text-sm min-h-[44px]"
                >
                  <option value="free">تبرع مجاني</option>
                  <option value="exchange">تبادل</option>
                  <option value="nominal">سعر رمزي</option>
                </select>
              </div>
            </div>

            {type === 'nominal' && (
              <div>
                <label className="block text-sm font-semibold mb-1">تفاصيل السعر الرمزي</label>
                <input
                  type="text"
                  value={priceNote}
                  onChange={(e) => setPriceNote(e.target.value)}
                  placeholder="مثال: تكلفة التصوير فقط"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-semibold mb-1">السنة الدراسية</label>
                <select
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
              <div>
                <label className="block text-sm font-semibold mb-1">الاختصاص</label>
                <select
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
            </div>

            <div>
              <label className="block text-sm font-semibold mb-1">معرّف التليغرام للتواصل</label>
              <input
                type="text"
                dir="ltr"
                value={telegram}
                onChange={(e) => setTelegram(e.target.value)}
                placeholder="@username"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3.5 py-2.5 text-sm text-left min-h-[44px]"
              />
            </div>

            <div>
              {imageUrl ? (
                <div className="relative">
                  <SafeImage
                    src={imageUrl}
                    alt="معاينة صورة الغرض"
                    className="w-full h-36 object-cover rounded-xl"
                  />
                  <button
                    type="button"
                    onClick={() => setImageUrl(undefined)}
                    aria-label="إزالة الصورة"
                    className="absolute top-2 left-2 w-8 h-8 rounded-full bg-black/70 text-white flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <label className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 py-3.5 px-4 text-sm font-semibold text-slate-600 dark:text-slate-300 cursor-pointer hover:border-[#6D28D9]">
                  <ImageIcon className="w-4 h-4 text-[#6D28D9]" />
                  <span>{compressing ? 'جارٍ ضغط الصورة...' : 'إرفاق صورة الغرض (اختياري)'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="sr-only"
                  />
                </label>
              )}
            </div>

            <button
              type="submit"
              disabled={compressing}
              className="w-full rounded-xl bg-[#6D28D9] text-white py-3 text-sm font-bold hover:bg-[#5B21B6] transition-colors min-h-[48px]"
            >
              {editingItem ? 'حفظ التعديلات' : 'نشر الغرض'}
            </button>
          </form>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={!!deleteTarget}
        title="حذف إعلان التبرع نهائياً؟"
        message={`هل أنت متأكد من حذف "${deleteTarget?.title ?? ''}" نهائياً؟ لا يمكن التراجع عن هذا الإجراء.`}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteDonation(deleteTarget.id);
            setDeleteTarget(null);
            if (selectedId === deleteTarget.id) setSelectedId(null);
          }
        }}
      />
    </div>
  );
}
