import React from 'react';

interface AddressSearchFieldProps {
  id?: string;
  label?: string;
  required?: boolean;
  value: string;
  onChange: (value: string) => void;
  onOpenPostcode: () => void;
  placeholder?: string;
  disabled?: boolean;
  maxLength?: number;
  helperRight?: React.ReactNode;
}

export function AddressSearchField({
  id,
  label = '상세 도로명 주소',
  required = true,
  value,
  onChange,
  onOpenPostcode,
  placeholder = "우측 '주소 검색'을 통해 찾으시거나 직접 입력하세요",
  disabled = false,
  maxLength = 200,
  helperRight,
}: AddressSearchFieldProps) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-bold text-slate-800">
          {label}
          {required && <span className="text-rose-500 ml-0.5">*</span>}
        </label>
        {helperRight}
      </div>

      <div className="flex items-center gap-2">
        <input
          id={id}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          maxLength={maxLength}
          disabled={disabled}
          className="flex-1 min-w-0 min-h-[46px] rounded-2xl bg-white border border-[#E2E8F0] px-4 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#136F78] focus:ring-2 focus:ring-[#136F78]/15 transition-colors disabled:bg-slate-50"
        />
        <button
          type="button"
          onClick={onOpenPostcode}
          disabled={disabled}
          className="min-h-[46px] px-4 rounded-2xl bg-[#136F78] hover:bg-[#0F5961] active:scale-[0.99] text-white text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 shadow-xs transition-all disabled:opacity-60"
        >
          주소 검색
        </button>
      </div>
    </div>
  );
}
