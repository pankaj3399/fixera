'use client';

import { useState, useEffect, useRef, useImperativeHandle, forwardRef, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import enProjectWizard from '@/messages/en/projectWizard.json';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Badge } from '@/components/ui/badge';
import {
  Plus,
  Trash2,
  Package,
  DollarSign,
  Clock,
  Shield,
  AlertCircle,
  Info,
} from 'lucide-react';
import { toast } from 'sonner';
import { useCommissionRate } from '@/hooks/useCommissionRate';
import { useCurrency } from '@/contexts/CurrencyContext';
import { useFetchedContentText } from '@/hooks/useFetchedContentText';
import {
  isLegacyPerBookingUnitPackage,
  packageDurationMode,
  pricingTypeChangeUpdates,
  withChosenDurationBasis,
  withOptionPricingUnit,
  withPerUnitDurationBasis,
  type RetainedPerUnitDuration,
} from '@/lib/packageDuration';
import {
  collectSubprojectErrors,
  isQuickAddItemIncluded,
} from '@/lib/projectWizardValidation';

interface IIncludedItem {
  name: string;
  description?: string;
  isCustom: boolean;
  hasServiceDetails?: boolean;
  serviceDetails?: IProfessionalInput[];
  // NEW: mark included items that originate from professional input fields
  isDynamicField?: boolean;
  fieldName?: string;
  /** Client-only: item came from the app's predefined fallback quick-add list. */
  predefined?: boolean;
}

interface IProfessionalInput {
  fieldName: string;
  value: string | number | { min: number; max: number } | undefined;
}

interface IMaterial {
  name: string;
  quantity?: string;
  unit?: string;
  description?: string;
}

interface ISubproject {
  id: string;
  name: string;
  description: string;
  projectType?: string[]; // NEW: Types for this subproject
  customProjectType?: string; // NEW: Custom project type when "Other" is selected
  professionalInputs?: IProfessionalInput[]; // NEW: Dynamic field values
  pricing: {
    type: 'fixed' | 'unit' | 'rfq';
    amount?: number;
    priceRange?: { min?: number; max?: number };
    minOrderQuantity?: number; // Unit pricing: minimum order quantity
    unit?: string; // Unit pricing: real service unit (m², hour, room...) persisted for invoices
    durationBasis?: 'per_booking' | 'per_unit';
  };
  errors?: {
    priceRange?: string;
    executionDurationRange?: string;
  };
  included: IIncludedItem[];
  materialsIncluded?: boolean; // Made optional
  materials?: IMaterial[];
  preparationDuration?: {
    value?: number;
    unit: 'hours' | 'days';
  };
  executionDuration: {
    value?: number;
    unit: 'hours' | 'days';
    range?: { min?: number; max?: number };
  };
  /** Wizard-only: per-unit duration kept while the pricing option is hourly. */
  retainedPerUnitDuration?: RetainedPerUnitDuration;
  buffer?: { // Made optional
    value?: number; // Value inside buffer also made optional
    unit: 'hours' | 'days';
  };
  intakeDuration?: {
    value: number;
    unit: 'hours' | 'days';
    buffer?: number;
  };
  warrantyPeriod: { value: number; unit: 'months' | 'years' };
}

interface IDynamicField {
  fieldName: string;
  fieldType: 'range' | 'dropdown' | 'number' | 'text';
  unit?: string;
  label: string;
  placeholder?: string;
  isRequired: boolean;
  isSingleNumber?: boolean;
  options?: string[];
  min?: number;
  max?: number;
}

interface ProjectData {
  subprojects?: ISubproject[];
  requiredProfessionalFields?: Array<{ fieldName: string; label?: string }>;
  category?: string;
  service?: string;
  areaOfWork?: string;
  timeMode?: 'hours' | 'days' | 'mixed';
  priceModel?: string;
  selectedPricingOption?: { name: string; pricingType: 'fixed_price' | 'price_per_unit'; unit?: string };
}

interface Step2Props {
  data: ProjectData;
  onChange: (data: ProjectData) => void;
  onValidate: (isValid: boolean) => void;
}

export interface Step2Ref {
  getCurrentData: () => ProjectData
  validateNow: () => boolean
  getConfigurationStatus: () => 'loading' | 'failed' | null
}

interface IServiceConfigurationIncludedItem {
  name?: string;
  isDynamic?: boolean;
  dynamicField?: {
    fieldName?: string;
    label?: string;
    unit?: string;
  };
}

// Predefined included items by service category. The English label is the
// canonical value saved with the project; the chips and saved list render the
// active-locale label from `step2.predefinedItems`.
const PREDEFINED_ITEM_ENGLISH_NAMES = enProjectWizard.step2.predefinedItems;
export type PredefinedItemKey = keyof typeof PREDEFINED_ITEM_ENGLISH_NAMES;

export const PREDEFINED_ITEM_KEY_BY_ENGLISH_NAME = new Map<string, PredefinedItemKey>(
  (Object.keys(PREDEFINED_ITEM_ENGLISH_NAMES) as PredefinedItemKey[]).map(
    (key) => [PREDEFINED_ITEM_ENGLISH_NAMES[key], key]
  )
);

const PREDEFINED_INCLUDED_ITEMS = {
  plumber: [
    'siteInspection',
    'materialCalculation',
    'professionalInstallation',
    'qualityTesting',
    'cleanupAfterWork',
    'basicWarranty',
    'emergencySupport',
    'maintenanceAdvice',
  ],
  electrician: [
    'safetyInspection',
    'wiringAssessment',
    'professionalInstallation',
    'codeComplianceCheck',
    'testingAndCertification',
    'cleanup',
    'safetyDocumentation',
    'usageInstructions',
  ],
  painter: [
    'surfacePreparation',
    'qualityPaintMaterials',
    'professionalApplication',
    'cleanLinesAndFinish',
    'cleanupAndDisposal',
    'touchUpService',
    'colorConsultation',
    'protectionOfFurniture',
  ],
  default: [
    'initialConsultation',
    'professionalExecution',
    'qualityMaterials',
    'cleanupAfterWork',
    'basicWarranty',
    'finalInspection',
    'customerWalkthrough',
    'maintenanceTips',
  ],
} as const;

type PredefinedService = keyof typeof PREDEFINED_INCLUDED_ITEMS;

// Display labels for the legacy unit words derived from the price model text.
// The raw unit stays untouched: it is persisted on the subproject and printed
// on invoices.
const UNIT_KEYS = {
  hour: 'unitLabels.hour',
  day: 'unitLabels.day',
  meter: 'unitLabels.meter',
  'm²': 'unitLabels.m2',
  m2: 'unitLabels.m2',
  room: 'unitLabels.room',
  piece: 'unitLabels.piece',
  unit: 'unitLabels.unit',
} as const;

// Check if pricing option is a fixed price type
const isFixedPriceOption = (selectedOption?: { pricingType: string }, priceModel?: string): boolean => {
  if (selectedOption) return selectedOption.pricingType === 'fixed_price';
  // Legacy fallback: text matching
  if (!priceModel) return false;
  const normalized = priceModel.toLowerCase().trim();
  return normalized === 'total price' || normalized === 'total' || normalized === 'fixed price';
};

// Get unit label from structured pricing option or legacy text
const getUnitLabel = (selectedOption?: { unit?: string }, priceModel?: string): string => {
  if (selectedOption?.unit) return selectedOption.unit;
  // Legacy fallback
  if (!priceModel) return 'unit';
  const normalized = priceModel.toLowerCase().trim();
  if (normalized.includes('m²') || normalized.includes('m2')) return 'm²';
  if (normalized.includes('hour')) return 'hour';
  if (normalized.includes('day')) return 'day';
  if (normalized.includes('meter')) return 'meter';
  if (normalized.includes('room')) return 'room';
  if (normalized.includes('piece')) return 'piece';
  return 'unit';
};

type PricingType = 'fixed' | 'unit' | 'rfq';

const getValidPricingTypes = (
  category?: string,
  selectedOption?: { pricingType: string },
  priceModel?: string,
  configPricingOptions?: Array<{ name: string; pricingType: string }>
): PricingType[] => {
  const isRenovation = category?.toLowerCase() === 'renovation';
  if (isRenovation) return ['rfq'];

  // When the user made a Step 1 selection, map that single choice to pricing types
  if (selectedOption) {
    if (selectedOption.pricingType === 'fixed_price') return ['fixed', 'rfq'];
    if (selectedOption.pricingType === 'price_per_unit') return ['unit', 'rfq'];
  }

  // Legacy string fallback when no structured selection
  if (priceModel) {
    const normalized = priceModel.toLowerCase().trim();
    if (normalized === 'rfq only' || normalized === 'rfq') return ['rfq'];
    if (isFixedPriceOption(undefined, priceModel)) return ['fixed', 'rfq'];
    return ['unit', 'rfq'];
  }

  // No user selection yet — derive from all config options so the dropdown isn't empty
  if (configPricingOptions && configPricingOptions.length > 0) {
    const types = new Set<PricingType>();
    for (const opt of configPricingOptions) {
      if (opt.pricingType === 'fixed_price') types.add('fixed');
      if (opt.pricingType === 'price_per_unit') types.add('unit');
    }
    types.add('rfq');
    return Array.from(types);
  }

  return ['fixed', 'rfq'];
};

const getDefaultPricingType = (
  category?: string,
  selectedOption?: { pricingType: string },
  priceModel?: string,
  configPricingOptions?: Array<{ name: string; pricingType: string }>
): PricingType => getValidPricingTypes(category, selectedOption, priceModel, configPricingOptions)[0];

const parseNumericInput = (raw: string): number | undefined => {
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  const parsed = parseFloat(trimmed);
  if (Number.isNaN(parsed) || !Number.isFinite(parsed) || parsed < 0) {
    return undefined;
  }
  return parsed;
};

const Step2Subprojects = forwardRef<Step2Ref, Step2Props>(function Step2Subprojects({
  data,
  onChange,
  onValidate,
}: Step2Props, ref) {
  const t = useTranslations('projectWizard');
  const { formatMoney } = useCurrency();
  // Service parameters, project types and included items set up by the admin, in the page language.
  const { ct, addTranslations } = useFetchedContentText();
  // Determine if this is a total price model or unit-based model
  const unitLabel = getUnitLabel(data.selectedPricingOption, data.priceModel);

  const unitDisplay = (unit: string) => {
    const key = UNIT_KEYS[unit.toLowerCase() as keyof typeof UNIT_KEYS];
    return key ? t(key) : ct(unit);
  };
  // Translated unit word for display only — `unitLabel` itself stays raw because
  // it can be persisted as the subproject's pricing unit.
  const unitDisplayLabel = unitDisplay(unitLabel);
  const durationUnitLabel = (unit: 'hours' | 'days') =>
    t(unit === 'days' ? 'unitLabels.days' : 'unitLabels.hours');

  const getPricingLabel = (
    pricingType: PricingType,
    unit: string,
    configPricingOptions: Array<{ name: string; pricingType: string }>,
    selectedPricingOption?: { name: string; pricingType: string },
  ): string => {
    // Map subproject pricing types to config pricingType values
    const typeMap: Record<string, string> = { fixed: 'fixed_price', unit: 'price_per_unit' };
    const configTypeKey = typeMap[pricingType] ?? null;

    // If we have a selected structured option and it matches this pricing type, use its name
    if (selectedPricingOption && configTypeKey === selectedPricingOption.pricingType) {
      return ct(selectedPricingOption.name);
    }

    // Try matching from all config options
    if (configTypeKey) {
      const match = configPricingOptions.find(o => o.pricingType === configTypeKey);
      if (match) return ct(match.name);
    }

    // Defaults
    if (pricingType === 'fixed') return t('step2.pricing.fixedLabel');
    if (pricingType === 'unit') return t('step2.pricing.unitLabel', { unit });
    return t('step2.pricing.rfqLabel');
  };

  // Persist the real service unit on unit-priced subprojects so invoices can
  // print it (e.g. "50 m²"). Fixed/RFQ pricing must not carry a unit.
  // The authoritative unit comes from the Step 1 selection; otherwise keep an
  // already-persisted unit (edit flow, where Step 1 is not re-mounted) and only
  // then fall back to the derived label.
  const withPricingUnit = (
    pricing: ISubproject['pricing'],
    fallbackUnit: string
  ): ISubproject['pricing'] => {
    if (pricing.type !== 'unit') return { ...pricing, unit: undefined };
    const authoritativeUnit = data.selectedPricingOption?.unit;
    return { ...pricing, unit: authoritativeUnit || pricing.unit || fallbackUnit };
  };

  const normalizePreparationDuration = (subproject?: ISubproject) => {
    const value =
      typeof subproject?.preparationDuration?.value === 'number'
        ? subproject.preparationDuration.value
        : undefined;
    const unit = (subproject?.preparationDuration?.unit || 'days') as
      | 'hours'
      | 'days';
    return { value, unit };
  };

  const resolvePreparationUnit = (subproject?: ISubproject) =>
    normalizePreparationDuration(subproject).unit;
  const [subprojects, setSubprojects] = useState<ISubproject[]>(() =>
    (data.subprojects || []).map((sub) => ({
      ...withOptionPricingUnit(sub, data.selectedPricingOption?.unit, unitLabel),
      preparationDuration: normalizePreparationDuration(sub),
    }))
  );

  // Professionals price their own base amounts locally with their rate (no customer endpoint).
  const { commissionPercent, commissionedPrice: customerPrice } = useCommissionRate();

  // NEW: Dynamic fields from backend
  const [dynamicFields, setDynamicFields] = useState<IDynamicField[]>([]);
  const [dynamicFieldsLoaded, setDynamicFieldsLoaded] = useState(false);
  const [dynamicFieldsError, setDynamicFieldsError] = useState(false);
  const dynamicFieldsRequestRef = useRef(0);
  const includedItemsRequestRef = useRef(0);
  const [projectTypes, setProjectTypes] = useState<string[]>([]);
  const [configPricingOptions, setConfigPricingOptions] = useState<Array<{ name: string; pricingType: string; unit?: string }>>([]);
  const [configIncludedItems, setConfigIncludedItems] = useState<
    {
      name: string;
      isDynamic?: boolean;
      fieldName?: string;
      label?: string;
      unit?: string;
    }[]
  >([]);

  // Compute valid pricing types from ALL config options (not just selected one)
  const validPricingTypes = getValidPricingTypes(
    data.category,
    data.selectedPricingOption,
    data.priceModel,
    configPricingOptions
  );

  const fetchDynamicFields = async () => {
    const requestId = ++dynamicFieldsRequestRef.current;
    setDynamicFieldsLoaded(false);
    setDynamicFieldsError(false);
    try {
      const params = new URLSearchParams({
        category: data.category || '',
        service: data.service || '',
      });
      if (data.areaOfWork) {
        params.append('areaOfWork', data.areaOfWork);
      }

      const response = await fetch(
        `${process.env.NEXT_PUBLIC_BACKEND_URL}/api/user/service-configuration/dynamic-fields?${params}`,
        { credentials: 'include' }
      );

      if (!response.ok) throw new Error('Dynamic field request failed');
      const result = await response.json();
      if (requestId === dynamicFieldsRequestRef.current) {
        const inputs = (result.data.professionalInputFields || []).map((f: IDynamicField) => ({
          ...f,
          isSingleNumber: f.isSingleNumber || false,
        }));
        addTranslations(result.contentTranslations);
        setDynamicFields(inputs);
        setProjectTypes(result.data.projectTypes || []);
      }
    } catch (error) {
      if (requestId === dynamicFieldsRequestRef.current) {
        console.error('Failed to fetch dynamic fields:', error);
        setDynamicFieldsError(true);
        toast.error(t('step2.toast.configFailed'));
      }
    } finally {
      if (requestId === dynamicFieldsRequestRef.current) setDynamicFieldsLoaded(true);
    }
  };

  const fetchServiceIncludedItems = async () => {
    const requestId = ++includedItemsRequestRef.current;
    setConfigIncludedItems([]);
    setConfigPricingOptions([]);
    try {
      const params = new URLSearchParams({
        category: data.category || '',
        service: data.service || '',
      });
      if (data.areaOfWork) params.append('areaOfWork', data.areaOfWork);

      const response = await fetch(
        `${process.env.NEXT_PUBLIC_BACKEND_URL}/api/user/service-configuration?${params}`,
        { credentials: 'include' }
      );

      if (response.ok) {
        const result = await response.json();
        if (requestId !== includedItemsRequestRef.current) return;
        const items = (result?.data?.includedItems || []).map(
          (it: IServiceConfigurationIncludedItem) => ({
            name: it?.name,
            isDynamic: !!it?.isDynamic,
            fieldName: it?.dynamicField?.fieldName,
            label: it?.dynamicField?.label,
            unit: it?.dynamicField?.unit,
          })
        );
        setConfigIncludedItems(
          items.filter((i: { name?: string }) => Boolean(i?.name))
        );
        addTranslations(result?.contentTranslations);
        // Store pricing options from service config
        setConfigPricingOptions(result?.data?.pricingOptions || []);
      } else {
        if (requestId !== includedItemsRequestRef.current) return;
        setConfigIncludedItems([]);
        setConfigPricingOptions([]);
      }
    } catch (error) {
      if (requestId !== includedItemsRequestRef.current) return;
      console.error('Failed to fetch service configuration:', error);
      setConfigIncludedItems([]);
      setConfigPricingOptions([]);
    }
  };

  // Fetch dynamic fields when category/service changes
  useEffect(() => {
    if (data.category && data.service) {
      setDynamicFieldsLoaded(false);
      fetchDynamicFields();
      fetchServiceIncludedItems();
    }
    return () => { dynamicFieldsRequestRef.current += 1; includedItemsRequestRef.current += 1; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.category, data.service, data.areaOfWork]);

  useEffect(() => {
    const requiredProfessionalFields = dynamicFields
      .filter((field) => field.isRequired)
      .map((field) => ({ fieldName: field.fieldName, label: ct(field.label) }));
    onChange({ ...data, subprojects, requiredProfessionalFields });
    validateForm(requiredProfessionalFields);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subprojects, dynamicFields]);

  // Fix pricing types when priceModel changes (ensure they match available options)
  useEffect(() => {
    const validTypes = getValidPricingTypes(data.category, data.selectedPricingOption, data.priceModel, configPricingOptions);
    const defaultType = getDefaultPricingType(data.category, data.selectedPricingOption, data.priceModel, configPricingOptions);

    setSubprojects((prev) => {
      const needsUpdate = prev.some(
        (sub) => !validTypes.includes(sub.pricing.type)
      );

      if (!needsUpdate || prev.length === 0) {
        return prev;
      }

      return prev.map((sub) => {
        if (!validTypes.includes(sub.pricing.type)) {
          return {
            ...sub,
            ...pricingTypeChangeUpdates(sub, withPricingUnit(withChosenDurationBasis({ ...sub.pricing, type: defaultType }), unitLabel)),
          };
        }
        return sub;
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.priceModel, data.selectedPricingOption, data.category, configPricingOptions]);

  // Keep the persisted unit in sync when the professional changes the selected
  // pricing option in Step 1 (unit label may change).
  useEffect(() => {
    setSubprojects((prev) => {
      const next = prev.map((sub) => withOptionPricingUnit(sub, data.selectedPricingOption?.unit, unitLabel));
      const changed = next.some((sub, index) => sub !== prev[index]);
      return changed ? next : prev;
    });
  }, [unitLabel, data.selectedPricingOption]);

  // Hourly unit packages store no professional execution duration: the hours
  // the customer books become the duration and calendar occupancy (6.A).
  const durationModesKey = subprojects
    .map((sub) => `${packageDurationMode(sub.pricing)}:${sub.executionDuration?.value ?? ''}:${sub.executionDuration?.unit ?? ''}`)
    .join('|');
  useEffect(() => {
    setSubprojects((prev) => {
      const next = prev.map((sub) =>
        packageDurationMode(sub.pricing) === 'customer_hours' &&
        (sub.executionDuration?.value !== undefined || sub.executionDuration?.unit !== 'hours')
          ? { ...sub, executionDuration: { ...sub.executionDuration, value: undefined, unit: 'hours' as const } }
          : sub
      );
      return next.some((sub, index) => sub !== prev[index]) ? next : prev;
    });
  }, [durationModesKey]);

  const validateForm = useCallback((
    requiredFields: Array<{ fieldName: string; label?: string }> = dynamicFields
      .filter((field) => field.isRequired)
      .map((field) => ({ fieldName: field.fieldName, label: ct(field.label) })),
  ) => {
    const awaitingConfiguration = Boolean(data.category && data.service && (!dynamicFieldsLoaded || dynamicFieldsError));
    const isValid =
      !awaitingConfiguration &&
      subprojects.length > 0 &&
      subprojects.every((sub, index) => collectSubprojectErrors(sub, index, t, requiredFields).length === 0);
    onValidate(isValid);
    return isValid;
  }, [data.category, data.service, dynamicFieldsLoaded, dynamicFieldsError, subprojects, dynamicFields, onValidate, t]);

  useImperativeHandle(ref, () => ({
    getCurrentData: () => ({ ...data, subprojects, requiredProfessionalFields: dynamicFields.filter(field => field.isRequired).map(field => ({ fieldName: field.fieldName, label: ct(field.label) })) }),
    validateNow: () => validateForm(),
    getConfigurationStatus: () => dynamicFieldsError ? 'failed' : data.category && data.service && !dynamicFieldsLoaded ? 'loading' : null,
  }), [data, subprojects, dynamicFields, dynamicFieldsLoaded, dynamicFieldsError, validateForm]);

  const addSubproject = () => {
    if (subprojects.length >= 5) {
      toast.error(t('step2.toast.maxSubprojects'));
      return;
    }

    // Set default pricing type based on category and priceModel
    const defaultPricingType = getDefaultPricingType(
      data.category,
      data.selectedPricingOption,
      data.priceModel,
      configPricingOptions
    );

    const newSubproject: ISubproject = {
      id: Date.now().toString(),
      name: '',
      description: '',
      projectType: [], // NEW: Empty types array
      professionalInputs: [], // NEW: Empty inputs array
      // A new unit package is priced and timed per unit (6.B); an hourly one
      // takes its duration from the hours the customer books (6.A).
      pricing: withPricingUnit(
        withChosenDurationBasis({
          type: defaultPricingType,
          amount: 0,
        }),
        unitLabel
      ),
      included: [],
      materialsIncluded: undefined,
      materials: [],
      preparationDuration: { value: undefined, unit: 'days' },
      executionDuration: {
        value: undefined,
        unit: 'days',
      },
      buffer: { value: undefined, unit: 'days' },
      warrantyPeriod: { value: 0, unit: 'years' },
    };

    setSubprojects([...subprojects, newSubproject]);
  };

  // NEW: Helper to update professional input values
  const updateProfessionalInput = (
    subprojectId: string,
    fieldName: string,
    value: string | number | { min: number; max: number } | undefined
  ) => {
    const subproject = subprojects.find((s) => s.id === subprojectId);
    if (!subproject) return;

    const existingInputs = subproject.professionalInputs || [];
    const existingIndex = existingInputs.findIndex(
      (i) => i.fieldName === fieldName
    );

    let updatedInputs;
    if (existingIndex >= 0) {
      updatedInputs = [...existingInputs];
      updatedInputs[existingIndex] = { fieldName, value };
    } else {
      updatedInputs = [...existingInputs, { fieldName, value }];
    }

    updateSubproject(subprojectId, { professionalInputs: updatedInputs });
  };

  // NEW: Helper to toggle project type
  const toggleProjectType = (subprojectId: string, type: string) => {
    const subproject = subprojects.find((s) => s.id === subprojectId);
    if (!subproject) return;

    const currentTypes = subproject.projectType || [];
    const updatedTypes = currentTypes.includes(type)
      ? currentTypes.filter((t) => t !== type)
      : [...currentTypes, type];

    updateSubproject(subprojectId, { projectType: updatedTypes });
  };

  const removeSubproject = (id: string) => {
    setSubprojects(subprojects.filter((sub) => sub.id !== id));
  };

  const updateSubproject = (id: string, updates: Partial<ISubproject>) => {
    setSubprojects(
      subprojects.map((sub) => (sub.id === id ? { ...sub, ...updates } : sub))
    );
  };

  const addIncludedItem = (
    subprojectId: string,
    itemName: string,
    isCustom: boolean = false,
    extra?: Partial<IIncludedItem>
  ) => {
    const newItem: IIncludedItem = {
      name: itemName,
      isCustom,
      ...(extra || {}),
    };

    updateSubproject(subprojectId, {
      included: [
        ...(subprojects.find((s) => s.id === subprojectId)?.included || []),
        newItem,
      ],
    });
  };

  const removeIncludedItem = (subprojectId: string, itemIndex: number) => {
    const subproject = subprojects.find((s) => s.id === subprojectId);
    if (subproject) {
      const removedItem = subproject.included[itemIndex];
      const updatedIncluded = subproject.included.filter(
        (_, index) => index !== itemIndex
      );
      const updates: Partial<ISubproject> = { included: updatedIncluded };

      // If removing a dynamic field, also clear its professional input
      if (removedItem && removedItem.isDynamicField && removedItem.fieldName) {
        const updatedInputs = (subproject.professionalInputs || []).filter(
          (input) => input.fieldName !== removedItem.fieldName
        );
        updates.professionalInputs = updatedInputs;
      }

      updateSubproject(subprojectId, updates);
    }
  };

  // Note: Dynamic fields are shown only when 'Service Details' is included

  const getQuickAddItems = (): {
    name: string;
    /** Chip label in the page language. */
    label?: string;
    fieldName?: string;
    predefined?: boolean;
  }[] => {
    // Prefer admin-configured included items (their names are data, not app copy)
    if (configIncludedItems.length > 0) {
      // Show only static included items here to avoid duplicating parameters
      return configIncludedItems
        .filter((i) => !i?.isDynamic && !i?.fieldName)
        .map((i) => ({ ...i, label: ct(i.name) }));
    }
    // Fallback to the app's predefined items: render the active locale, save the
    // canonical English label so projects stay language-independent.
    const service: PredefinedService =
      data.service && data.service in PREDEFINED_INCLUDED_ITEMS
        ? (data.service as PredefinedService)
        : 'default';
    const names = PREDEFINED_INCLUDED_ITEMS[service];
    return names.map((key) => ({
      name: PREDEFINED_ITEM_ENGLISH_NAMES[key],
      label: t(`step2.predefinedItems.${key}`),
      predefined: true,
    }));
  };

  // Text the professional typed is shown as written; every other item came
  // from the admin's configuration or the app's own list (also after a reload,
  // when the client-only `predefined` mark is gone).
  const getIncludedItemLabel = (item: IIncludedItem) => {
    if (item.isCustom) return item.name;
    const configured = ct(item.name);
    if (configured !== item.name) return configured;
    const key = PREDEFINED_ITEM_KEY_BY_ENGLISH_NAME.get(item.name);
    return key ? t(`step2.predefinedItems.${key}`) : item.name;
  };

  const addMaterial = (subprojectId: string, material: IMaterial) => {
    const subproject = subprojects.find((s) => s.id === subprojectId);
    if (!subproject) return;

    updateSubproject(subprojectId, {
      materials: [...(subproject.materials || []), material],
    });
  };

  const removeMaterial = (subprojectId: string, materialIndex: number) => {
    const subproject = subprojects.find((s) => s.id === subprojectId);
    if (!subproject) return;

    updateSubproject(subprojectId, {
      materials: (subproject.materials || []).filter(
        (_, index) => index !== materialIndex
      ),
    });
  };

  const calculateTotalPrice = () => {
    return subprojects.reduce((total, sub) => {
      if (sub.pricing.type === 'fixed' && sub.pricing.amount) {
        return total + sub.pricing.amount;
      }
      return total;
    }, 0);
  };

  return (
    <div className='space-y-6'>
      {/* Header */}
      <Card>
        <CardHeader>
          <CardTitle className='flex items-center space-x-2'>
            <Package className='w-5 h-5' />
            <span>{t('step2.header.title')}</span>
          </CardTitle>
          <CardDescription>
            {t('step2.header.description')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className='flex flex-wrap items-center justify-between gap-3'>
            <div className='text-sm text-gray-600'>
              {t('step2.header.packagesCreated', { count: subprojects.length })}
            </div>
            <Button onClick={addSubproject} disabled={subprojects.length >= 5}>
              <Plus className='w-4 h-4 mr-2' />
              {t('step2.header.addPackage')}
            </Button>
          </div>
        </CardContent>
      </Card>

      {dynamicFieldsError && (
        <Card role='alert' className='border-red-300'>
          <CardContent className='flex items-center justify-between gap-3 py-4'>
            <p className='text-sm text-red-700'>{t('step2.toast.configFailed')}</p>
            <Button type='button' variant='outline' onClick={() => void fetchDynamicFields()}>{t('step2.toast.configRetry')}</Button>
          </CardContent>
        </Card>
      )}
      {data.category && data.service && !dynamicFieldsLoaded && !dynamicFieldsError && (
        <p role='status' className='text-sm text-gray-600'>{t('step2.toast.configLoading')}</p>
      )}

      {/* Subprojects List */}
      {subprojects.length === 0 ? (
        <Card>
          <CardContent className='py-12 text-center'>
            <Package className='w-12 h-12 text-gray-400 mx-auto mb-4' />
            <h3 className='text-lg font-semibold text-gray-900 mb-2'>
              {t('step2.empty.title')}
            </h3>
            <p className='text-gray-600 mb-6'>
              {t('step2.empty.description')}
            </p>
            <Button onClick={addSubproject}>
              <Plus className='w-4 h-4 mr-2' />
              {t('step2.empty.createFirst')}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className='space-y-6'>
          {subprojects.map((subproject, index) => (
            <Card key={subproject.id} className='border-2'>
              <CardHeader className='px-3 sm:px-6'>
                <div className='flex items-center justify-between gap-3'>
                  <CardTitle className='min-w-0 break-words text-lg leading-snug'>
                    {subproject.name
                      ? t('step2.packageTitleNamed', { index: index + 1, name: subproject.name })
                      : t('step2.packageTitle', { index: index + 1 })}
                  </CardTitle>
                  <Button
                    variant='outline'
                    size='sm'
                    onClick={() => removeSubproject(subproject.id)}
                    className='text-red-600 hover:text-red-700'
                  >
                    <Trash2 className='w-4 h-4' />
                  </Button>
                </div>
              </CardHeader>

              <CardContent className='space-y-6 px-3 sm:px-6'>
                {/* Basic Info */}
                <div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
                  <div>
                    <Label htmlFor={`name-${subproject.id}`}>
                      {t('step2.nameLabel')}
                    </Label>
                    <Input
                      id={`name-${subproject.id}`}
                      value={subproject.name}
                      onChange={(e) =>
                        updateSubproject(subproject.id, {
                          name: e.target.value,
                        })
                      }
                      placeholder={t('step2.namePlaceholder')}
                      maxLength={100}
                    />
                  </div>
                  <div>
                    <Label htmlFor={`warranty-${subproject.id}`}>
                      {t('step2.warrantyLabel')}
                    </Label>
                    <div className='flex space-x-2'>
                      <Select
                        value={
                          subproject.warrantyPeriod.value === 0
                            ? '0-years'
                            : `${subproject.warrantyPeriod.unit}`
                        }
                        onValueChange={(value) => {
                          if (value === '0-years') {
                            updateSubproject(subproject.id, {
                              warrantyPeriod: { value: 0, unit: 'years' },
                            });
                          } else if (value === 'months') {
                            updateSubproject(subproject.id, {
                              warrantyPeriod: { value: 1, unit: 'months' },
                            });
                          } else if (value === 'years') {
                            updateSubproject(subproject.id, {
                              warrantyPeriod: { value: 1, unit: 'years' },
                            });
                          }
                        }}
                      >
                        <SelectTrigger className='w-32'>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value='0-years'>{t('step2.warrantyNone')}</SelectItem>
                          <SelectItem value='months'>{t('step2.warrantyMonths')}</SelectItem>
                          <SelectItem value='years'>{t('step2.warrantyYears')}</SelectItem>
                        </SelectContent>
                      </Select>
                      {subproject.warrantyPeriod.value > 0 && (
                        <Input
                          type='number'
                          min='1'
                          max='10'
                          value={subproject.warrantyPeriod.value}
                          onChange={(e) => {
                            const parsed = parseNumericInput(e.target.value) || 1;
                            const clamped = Math.min(Math.max(parsed, 1), 10);
                            updateSubproject(subproject.id, {
                              warrantyPeriod: {
                                ...subproject.warrantyPeriod,
                                value: clamped,
                              },
                            });
                          }}
                          className='w-20'
                        />
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <Label htmlFor={`description-${subproject.id}`}>
                    {t('step2.scopeLabel')}
                  </Label>
                  <Textarea
                    id={`description-${subproject.id}`}
                    value={subproject.description}
                    onChange={(e) =>
                      updateSubproject(subproject.id, {
                        description: e.target.value,
                      })
                    }
                    placeholder={t('step2.scopePlaceholder')}
                    minLength={10}
                    maxLength={100}
                    rows={3}
                  />
                  <p className={`text-sm mt-1 ${subproject.description.length < 10 ? 'text-red-500' : 'text-gray-500'}`}>
                    {t('step2.scopeCounter', { count: subproject.description.length })}
                  </p>
                </div>

                {/* NEW: Project Types */}
                {projectTypes.length > 0 && (
                  <div className='rounded-lg border bg-green-50 p-3 sm:p-4'>
                    <h4 className='font-semibold mb-3'>{t('step2.projectTypes.title')}</h4>
                    <p className='text-sm text-gray-600 mb-3'>
                      {t('step2.projectTypes.description')}
                    </p>
                    <div className='grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3'>
                      {projectTypes.map((type) => (
                        <div key={type} className='flex items-center space-x-2'>
                          <Checkbox
                            id={`type-${subproject.id}-${type}`}
                            checked={
                              subproject.projectType?.includes(type) || false
                            }
                            onCheckedChange={() =>
                              toggleProjectType(subproject.id, type)
                            }
                          />
                          <Label
                            htmlFor={`type-${subproject.id}-${type}`}
                            className='text-sm'
                          >
                            {ct(type)}
                          </Label>
                        </div>
                      ))}
                      {/* Always show "Other" option */}
                      <div className='flex items-center space-x-2'>
                        <Checkbox
                          id={`type-${subproject.id}-Other`}
                          checked={
                            subproject.projectType?.includes('Other') || false
                          }
                          onCheckedChange={() =>
                            toggleProjectType(subproject.id, 'Other')
                          }
                        />
                        <Label
                          htmlFor={`type-${subproject.id}-Other`}
                          className='text-sm'
                        >
                          {t('step2.projectTypes.other')}
                        </Label>
                      </div>
                    </div>

                    {/* Show custom input if "Other" is selected */}
                    {subproject.projectType?.includes('Other') && (
                      <div className='mt-3'>
                        <Label htmlFor={`custom-type-${subproject.id}`}>
                          {t('step2.projectTypes.customLabel')}
                        </Label>
                        <Input
                          id={`custom-type-${subproject.id}`}
                          value={subproject.customProjectType || ''}
                          onChange={(e) =>
                            updateSubproject(subproject.id, {
                              customProjectType: e.target.value,
                            })
                          }
                          placeholder={t('step2.projectTypes.customPlaceholder')}
                          maxLength={100}
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* MERGED: Dynamic Professional Input Fields now inside What's Included */}

                {/* Pricing */}
                <div className='rounded-lg border bg-blue-50 p-3 sm:p-4'>
                  <h4 className='font-semibold mb-4 flex items-center'>
                    <DollarSign className='w-4 h-4 mr-2' />
                    {t('step2.pricing.title')}
                  </h4>

                  <div className='grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3'>
                    <div>
                      <Label>{t('step2.pricing.typeLabel')}</Label>
                      <Select
                        value={subproject.pricing.type}
                        onValueChange={(value: 'fixed' | 'unit' | 'rfq') => {
                          updateSubproject(
                            subproject.id,
                            pricingTypeChangeUpdates(subproject, withPricingUnit(withChosenDurationBasis({ ...subproject.pricing, type: value }), unitLabel)),
                          );
                        }}
                      >
                        <SelectTrigger className='w-full min-w-0'>
                          <SelectValue placeholder={t('step2.pricing.typePlaceholder')} />
                        </SelectTrigger>
                        <SelectContent>
                          {validPricingTypes.map((pricingType) => (
                              <SelectItem key={pricingType} value={pricingType}>
                                {getPricingLabel(pricingType, unitDisplayLabel, configPricingOptions, data.selectedPricingOption)}
                              </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className='text-xs text-gray-500'>
                        {t('step2.pricing.currentSelection', {
                          label: getPricingLabel(subproject.pricing.type, unitDisplayLabel, configPricingOptions, data.selectedPricingOption),
                        })}
                      </p>
                    </div>

                    {subproject.pricing.type === 'fixed' && (
                      <>
                        <div>
                          <Label>{t('step2.pricing.priceLabel')}</Label>
                          <Input
                            type='number'
                            min='0'
                            step='0.01'
                            value={subproject.pricing.amount || ''}
                            onChange={(e) =>
                              updateSubproject(subproject.id, {
                                pricing: {
                                  ...subproject.pricing,
                                  amount: parseFloat(e.target.value),
                                },
                              })
                            }
                            placeholder={t('step2.pricing.amountPlaceholder')}
                          />
                          {(commissionPercent ?? 0) > 0 && subproject.pricing.amount ? (
                            <p className='text-xs text-gray-500 mt-1'>
                              {t.rich('step2.pricing.customerSees', {
                                amount: (chunks) => <span className='font-medium text-blue-600'>{chunks}</span>,
                                price: formatMoney(customerPrice(subproject.pricing.amount)),
                                fee: commissionPercent ?? 0,
                              })}
                            </p>
                          ) : null}
                        </div>
                      </>
                    )}

                    {subproject.pricing.type === 'unit' && (
                      <>
                        <div>
                          <Label>{t('step2.pricing.pricePerUnitLabel', { unit: unitDisplayLabel })}</Label>
                          <Input
                            type='number'
                            min='0'
                            step='0.01'
                            value={subproject.pricing.amount || ''}
                            onChange={(e) =>
                              updateSubproject(subproject.id, {
                                pricing: {
                                  ...subproject.pricing,
                                  amount: parseFloat(e.target.value),
                                },
                              })
                            }
                            placeholder={t('step2.pricing.amountPlaceholder')}
                          />
                          {(commissionPercent ?? 0) > 0 && subproject.pricing.amount ? (
                            <p className='text-xs text-gray-500 mt-1'>
                              {t.rich('step2.pricing.customerSeesPerUnit', {
                                amount: (chunks) => <span className='font-medium text-blue-600'>{chunks}</span>,
                                price: formatMoney(customerPrice(subproject.pricing.amount)),
                                unit: unitDisplayLabel,
                                fee: commissionPercent ?? 0,
                              })}
                            </p>
                          ) : null}
                        </div>
                        <div>
                          <Label>{t('step2.pricing.minOrderLabel', { unit: unitDisplayLabel })}</Label>
                          <Input
                            type='number'
                            min='1'
                            step='1'
                            value={subproject.pricing.minOrderQuantity || ''}
                            onChange={(e) =>
                              updateSubproject(subproject.id, {
                                pricing: {
                                  ...subproject.pricing,
                                  minOrderQuantity:
                                    parseNumericInput(e.target.value),
                                },
                              })
                            }
                            placeholder='1'
                          />
                          <p className='text-xs text-gray-500 mt-1'>
                            {t('step2.pricing.minOrderHint')}
                          </p>
                        </div>
                      </>
                    )}

                    {subproject.pricing.type === 'rfq' && (
                      <>
                        <div className='min-w-0 lg:col-span-2'>
                          <Label>{t('step2.pricing.rangeLabel')}</Label>
                          <div className='flex gap-2'>
                            <Input
                              type='number'
                              min='0'
                              step='0.01'
                              value={subproject.pricing.priceRange?.min ?? ''}
                              onChange={(e) => {
                                const newMin =
                                  e.target.value === ''
                                    ? undefined
                                    : parseFloat(e.target.value);
                                const currentMax =
                                  subproject.pricing.priceRange?.max;
                                const hasError =
                                  newMin !== undefined &&
                                  currentMax !== undefined &&
                                  newMin > currentMax;
                                updateSubproject(subproject.id, {
                                  pricing: {
                                    ...subproject.pricing,
                                    priceRange: {
                                      min: newMin,
                                      max: currentMax,
                                    },
                                  },
                                  errors: {
                                    ...subproject.errors,
                                    priceRange: hasError
                                      ? t('step2.pricing.priceRangeError')
                                      : undefined,
                                  },
                                });
                              }}
                              placeholder={t('step2.pricing.minPricePlaceholder')}
                              className={
                                subproject.errors?.priceRange
                                  ? 'border-red-500'
                                  : ''
                              }
                            />
                            <span className='self-center'>{t('common.to')}</span>
                            <Input
                              type='number'
                              min='0'
                              step='0.01'
                              value={subproject.pricing.priceRange?.max ?? ''}
                              onChange={(e) => {
                                const newMax =
                                  e.target.value === ''
                                    ? undefined
                                    : parseFloat(e.target.value);
                                const currentMin =
                                  subproject.pricing.priceRange?.min;
                                const hasError =
                                  newMax !== undefined &&
                                  currentMin !== undefined &&
                                  currentMin > newMax;
                                updateSubproject(subproject.id, {
                                  pricing: {
                                    ...subproject.pricing,
                                    priceRange: {
                                      min: currentMin,
                                      max: newMax,
                                    },
                                  },
                                  errors: {
                                    ...subproject.errors,
                                    priceRange: hasError
                                      ? t('step2.pricing.priceRangeError')
                                      : undefined,
                                  },
                                });
                              }}
                              placeholder={t('step2.pricing.maxPricePlaceholder')}
                              className={
                                subproject.errors?.priceRange
                                  ? 'border-red-500'
                                  : ''
                              }
                            />
                          </div>
                          {subproject.errors?.priceRange && (
                            <p className='text-xs text-red-500 mt-1 flex items-center'>
                              <AlertCircle className='w-3 h-3 mr-1' />
                              {subproject.errors.priceRange}
                            </p>
                          )}
                          {(commissionPercent ?? 0) > 0 && (subproject.pricing.priceRange?.min != null || subproject.pricing.priceRange?.max != null) ? (
                            <p className='text-xs text-gray-500 mt-1'>
                              {t.rich('step2.pricing.customerSeesRange', {
                                amount: (chunks) => <span className='font-medium text-blue-600'>{chunks}</span>,
                                min: subproject.pricing.priceRange?.min != null ? formatMoney(customerPrice(subproject.pricing.priceRange.min)) : '...',
                                max: subproject.pricing.priceRange?.max != null ? formatMoney(customerPrice(subproject.pricing.priceRange.max)) : '...',
                                fee: commissionPercent ?? 0,
                              })}
                            </p>
                          ) : null}
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* What's Included */}
                <div className='rounded-lg border p-3 sm:p-4'>
                  <div className='mb-4'>
                    <h4 className='font-semibold flex items-center mb-4'>
                      <Shield className='w-4 h-4 mr-2' />
                      {t('step2.included.title')}
                    </h4>
                    <div className='mb-4'>
                      <Label className='text-sm font-medium'>
                        {t('step2.included.materialsIncludedLabel')}
                      </Label>
                      <RadioGroup
                        value={subproject.materialsIncluded === true ? 'yes' : subproject.materialsIncluded === false ? 'no' : ''}
                        onValueChange={(value) => {
                          const materialsIncluded = value === 'yes';
                          updateSubproject(subproject.id, {
                            materialsIncluded,
                            // Clear materials list if switching to "no"
                            materials: materialsIncluded
                              ? subproject.materials
                              : [],
                          });
                        }}
                      >
                        <div className='flex items-center space-x-4 mt-2'>
                          <div className='flex items-center space-x-2'>
                            <RadioGroupItem
                              value='yes'
                              id={`materials-yes-${subproject.id}`}
                            />
                            <Label
                              htmlFor={`materials-yes-${subproject.id}`}
                              className='text-sm font-normal'
                            >
                              {t('common.yes')}
                            </Label>
                          </div>
                          <div className='flex items-center space-x-2'>
                            <RadioGroupItem
                              value='no'
                              id={`materials-no-${subproject.id}`}
                            />
                            <Label
                              htmlFor={`materials-no-${subproject.id}`}
                              className='text-sm font-normal'
                            >
                              {t('common.no')}
                            </Label>
                          </div>
                        </div>
                      </RadioGroup>
                    </div>

                    {/* Materials List - Show when materialsIncluded is true */}
                    {subproject.materialsIncluded && (
                      <div className='border-t pt-4 mt-4'>
                        <div className='mb-3'>
                          <Label className='text-sm font-medium'>
                            {t('step2.included.materialsLabel')}
                          </Label>
                          <p className='text-xs text-gray-500 mt-1'>
                            {t('step2.included.materialsHint')}
                          </p>
                        </div>

                        {/* Add Material Form */}
                        <div className='mb-4 grid grid-cols-2 gap-2 md:grid-cols-12'>
                          <Input
                            id={`material-name-${subproject.id}`}
                            placeholder={t('step2.included.materialNamePlaceholder')}
                            className='col-span-2 md:col-span-4'
                            onKeyPress={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const name = (
                                  e.target as HTMLInputElement
                                ).value.trim();
                                const qty = (
                                  document.getElementById(
                                    `material-qty-${subproject.id}`
                                  ) as HTMLInputElement
                                )?.value.trim();
                                const unit = (
                                  document.getElementById(
                                    `material-unit-${subproject.id}`
                                  ) as HTMLInputElement
                                )?.value.trim();
                                const desc = (
                                  document.getElementById(
                                    `material-desc-${subproject.id}`
                                  ) as HTMLInputElement
                                )?.value.trim();

                                if (name) {
                                  addMaterial(subproject.id, {
                                    name,
                                    quantity: qty || undefined,
                                    unit: unit || undefined,
                                    description: desc || undefined,
                                  });
                                  // Clear inputs
                                  (e.target as HTMLInputElement).value = '';
                                  if (
                                    document.getElementById(
                                      `material-qty-${subproject.id}`
                                    )
                                  ) {
                                    (
                                      document.getElementById(
                                        `material-qty-${subproject.id}`
                                      ) as HTMLInputElement
                                    ).value = '';
                                  }
                                  if (
                                    document.getElementById(
                                      `material-unit-${subproject.id}`
                                    )
                                  ) {
                                    (
                                      document.getElementById(
                                        `material-unit-${subproject.id}`
                                      ) as HTMLInputElement
                                    ).value = '';
                                  }
                                  if (
                                    document.getElementById(
                                      `material-desc-${subproject.id}`
                                    )
                                  ) {
                                    (
                                      document.getElementById(
                                        `material-desc-${subproject.id}`
                                      ) as HTMLInputElement
                                    ).value = '';
                                  }
                                }
                              }
                            }}
                          />
                          <Input
                            id={`material-qty-${subproject.id}`}
                            placeholder={t('step2.included.quantityPlaceholder')}
                            className='md:col-span-2'
                          />
                          <Input
                            id={`material-unit-${subproject.id}`}
                            placeholder={t('step2.included.unitPlaceholder')}
                            className='md:col-span-2'
                          />
                          <Input
                            id={`material-desc-${subproject.id}`}
                            placeholder={t('step2.included.descriptionPlaceholder')}
                            className='col-span-2 md:col-span-3'
                          />
                          <Button
                            variant='outline'
                            size='sm'
                            className='col-span-2 h-9 md:col-span-1'
                            aria-label={t('common.add')}
                            onClick={() => {
                              const name = (
                                document.getElementById(
                                  `material-name-${subproject.id}`
                                ) as HTMLInputElement
                              )?.value.trim();
                              const qty = (
                                document.getElementById(
                                  `material-qty-${subproject.id}`
                                ) as HTMLInputElement
                              )?.value.trim();
                              const unit = (
                                document.getElementById(
                                  `material-unit-${subproject.id}`
                                ) as HTMLInputElement
                              )?.value.trim();
                              const desc = (
                                document.getElementById(
                                  `material-desc-${subproject.id}`
                                ) as HTMLInputElement
                              )?.value.trim();

                              if (name) {
                                addMaterial(subproject.id, {
                                  name,
                                  quantity: qty || undefined,
                                  unit: unit || undefined,
                                  description: desc || undefined,
                                });
                                // Clear inputs
                                (
                                  document.getElementById(
                                    `material-name-${subproject.id}`
                                  ) as HTMLInputElement
                                ).value = '';
                                (
                                  document.getElementById(
                                    `material-qty-${subproject.id}`
                                  ) as HTMLInputElement
                                ).value = '';
                                (
                                  document.getElementById(
                                    `material-unit-${subproject.id}`
                                  ) as HTMLInputElement
                                ).value = '';
                                (
                                  document.getElementById(
                                    `material-desc-${subproject.id}`
                                  ) as HTMLInputElement
                                ).value = '';
                              } else {
                                toast.error(t('step2.toast.materialNameRequired'));
                              }
                            }}
                          >
                            <Plus className='w-4 h-4' />
                          </Button>
                        </div>

                        {/* Materials List */}
                        {subproject.materials &&
                          subproject.materials.length > 0 ? (
                          <div className='space-y-2 max-h-64 overflow-y-auto'>
                            {subproject.materials.map((material, index) => (
                              <div
                                key={index}
                                className='flex items-start justify-between p-3 bg-blue-50 rounded border border-blue-200'
                              >
                                <div className='flex-1'>
                                  <div className='font-medium text-sm'>
                                    {material.name}
                                  </div>
                                  <div className='text-xs text-gray-600 mt-1'>
                                    {material.quantity && material.unit && (
                                      <span className='mr-3'>
                                        <strong>{t('step2.included.qty')}</strong>{' '}
                                        {material.quantity} {material.unit}
                                      </span>
                                    )}
                                    {material.description && (
                                      <span>{material.description}</span>
                                    )}
                                  </div>
                                </div>
                                <Button
                                  variant='ghost'
                                  size='sm'
                                  onClick={() =>
                                    removeMaterial(subproject.id, index)
                                  }
                                  className='w-6 h-6 p-0 text-red-500 hover:text-red-700 ml-2'
                                >
                                  <Trash2 className='w-3 h-3' />
                                </Button>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className='flex items-center space-x-2 text-amber-600 bg-amber-50 p-3 rounded'>
                            <AlertCircle className='w-4 h-4' />
                            <span className='text-sm'>
                              {t('step2.included.addMaterialHint')}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Dynamic Fields as Individual Items */}
                  {dynamicFields.length > 0 && (
                    <div className='mb-4'>
                      <Label className='text-sm font-medium'>
                        {t('step2.included.parametersLabel')}
                      </Label>
                      <div className='flex flex-wrap gap-2 mt-2'>
                        {dynamicFields.map((field) => (
                          <Button
                            key={field.fieldName}
                            variant='outline'
                            size='sm'
                            className='h-auto min-h-8 max-w-full whitespace-normal py-1.5 text-left'
                            onClick={() =>
                              addIncludedItem(
                                subproject.id,
                                field.label,
                                false,
                                {
                                  isDynamicField: true,
                                  fieldName: field.fieldName,
                                }
                              )
                            }
                            disabled={subproject.included.some(
                              (inc) => inc.fieldName === field.fieldName
                            )}
                          >
                            {ct(field.label)}
                            {field.unit && (
                              <span className='text-gray-500 text-xs ml-1'>
                                ({unitDisplay(field.unit)})
                              </span>
                            )}
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Predefined Items (from Admin Config if available) */}
                  <div className='mb-4'>
                    <Label className='text-sm font-medium'>
                      {t('step2.included.quickAddLabel')}
                    </Label>
                    <div className='flex flex-wrap gap-2 mt-2'>
                      {getQuickAddItems().map((item, index) => (
                        <Button
                          key={index}
                          variant='outline'
                          size='sm'
                          className='h-auto min-h-8 max-w-full whitespace-normal py-1.5 text-left'
                          onClick={() =>
                            item.fieldName
                              ? addIncludedItem(
                                subproject.id,
                                item.name,
                                false,
                                {
                                  isDynamicField: true,
                                  fieldName: item.fieldName,
                                }
                              )
                              : addIncludedItem(
                                subproject.id,
                                item.name,
                                false,
                                item.predefined ? { predefined: true } : undefined
                              )
                          }
                          disabled={
                            item.fieldName
                              ? subproject.included.some(
                                (inc) => inc.fieldName === item.fieldName
                              )
                              : isQuickAddItemIncluded(
                                subproject.included.map((inc) => inc.name),
                                item.name,
                                item.label
                              )
                          }
                        >
                          {item.label ?? item.name}
                        </Button>
                      ))}
                    </div>
                  </div>

                  {/* Custom Item Input */}
                  <div className='flex space-x-2 mb-4'>
                    <Input
                      placeholder={t('step2.included.customItemPlaceholder')}
                      onKeyPress={(e) => {
                        if (e.key === 'Enter') {
                          const input = e.target as HTMLInputElement;
                          if (input.value.trim()) {
                            addIncludedItem(
                              subproject.id,
                              input.value.trim(),
                              true
                            );
                            input.value = '';
                          }
                        }
                      }}
                    />
                    <Button
                      variant='outline'
                      onClick={(e) => {
                        const input = (
                          e.target as HTMLElement
                        ).parentElement?.querySelector('input');
                        if (input?.value.trim()) {
                          addIncludedItem(
                            subproject.id,
                            input.value.trim(),
                            true
                          );
                          input.value = '';
                        }
                      }}
                    >
                      {t('common.add')}
                    </Button>
                  </div>

                  {/* Included Items List */}
                  {subproject.included.length > 0 && (
                    <div className='space-y-3'>
                      {subproject.included.map((item, index) => {
                        const dynamicField =
                          item.isDynamicField && item.fieldName
                            ? dynamicFields.find(
                              (f) => f.fieldName === item.fieldName
                            )
                            : null;

                        const currentValue = dynamicField
                          ? subproject.professionalInputs?.find(
                            (input) => input.fieldName === item.fieldName
                          )?.value
                          : null;

                        return (
                          <div
                            key={index}
                            className={`p-3 rounded border ${item.isDynamicField
                              ? 'bg-purple-50 border-purple-200'
                              : 'bg-gray-50 border-gray-200'
                              }`}
                          >
                            <div className='mb-2 flex items-center justify-between gap-2'>
                              <span className='min-w-0 break-words text-sm font-medium'>
                                {getIncludedItemLabel(item)}
                                {dynamicField?.isRequired && (
                                  <span className='text-red-500 ml-1'>*</span>
                                )}
                              </span>
                              <div className='flex shrink-0 items-center space-x-2'>
                                {item.isCustom && (
                                  <Badge variant='outline' className='text-xs'>
                                    {t('step2.included.customBadge')}
                                  </Badge>
                                )}
                                {item.isDynamicField && (
                                  <Badge
                                    variant='outline'
                                    className='text-xs bg-purple-100'
                                  >
                                    {t('step2.included.parameterBadge')}
                                  </Badge>
                                )}
                                <Button
                                  variant='ghost'
                                  size='sm'
                                  onClick={() =>
                                    removeIncludedItem(subproject.id, index)
                                  }
                                  className='w-6 h-6 p-0 text-red-500 hover:text-red-700'
                                >
                                  <Trash2 className='w-3 h-3' />
                                </Button>
                              </div>
                            </div>

                            {/* Show input field for dynamic fields */}
                            {dynamicField && (
                              <div className='mt-2'>
                                {dynamicField.fieldType === 'dropdown' && (
                                  <Select
                                    value={(currentValue as string) || ''}
                                    onValueChange={(value) =>
                                      updateProfessionalInput(
                                        subproject.id,
                                        dynamicField.fieldName,
                                        value
                                      )
                                    }
                                  >
                                    <SelectTrigger className='h-8'>
                                      <SelectValue
                                        placeholder={
                                          ct(dynamicField.placeholder) ||
                                          t('step2.included.selectFieldPlaceholder', { field: ct(dynamicField.label) })
                                        }
                                      />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {dynamicField.options
                                        ?.filter(
                                          (option) => option && option.trim()
                                        )
                                        .map((option) => (
                                          <SelectItem
                                            key={option}
                                            value={option}
                                          >
                                            {ct(option)}
                                          </SelectItem>
                                        ))}
                                    </SelectContent>
                                  </Select>
                                )}

                                {dynamicField.fieldType === 'range' &&
                                  (dynamicField.isSingleNumber ? (
                                    <Input
                                      type='number'
                                      min={dynamicField.min}
                                      max={dynamicField.max}
                                      value={(currentValue as number) ?? ''}
                                      onChange={(e) => {
                                        const parsed = parseFloat(e.target.value);
                                        updateProfessionalInput(
                                          subproject.id,
                                          dynamicField.fieldName,
                                          e.target.value === '' ? undefined : (isNaN(parsed) ? undefined : parsed)
                                        );
                                      }}
                                      placeholder={
                                        ct(dynamicField.placeholder) ||
                                        t('step2.included.enterFieldPlaceholder', { field: ct(dynamicField.label) })
                                      }
                                      className='h-8'
                                    />
                                  ) : (
                                    <div className='flex space-x-2'>
                                      <Input
                                        type='number'
                                        min={dynamicField.min}
                                        max={dynamicField.max}
                                        value={
                                          typeof currentValue === 'object' &&
                                            currentValue !== null
                                            ? (
                                              currentValue as {
                                                min: number;
                                                max: number;
                                              }
                                            ).min
                                            : ''
                                        }
                                        onChange={(e) => {
                                          const newValue = {
                                            min:
                                              parseFloat(e.target.value) ||
                                              dynamicField.min ||
                                              0,
                                            max:
                                              typeof currentValue ===
                                                'object' &&
                                                currentValue !== null
                                                ? (
                                                  currentValue as {
                                                    min: number;
                                                    max: number;
                                                  }
                                                ).max
                                                : dynamicField.max || 0,
                                          };
                                          updateProfessionalInput(
                                            subproject.id,
                                            dynamicField.fieldName,
                                            newValue
                                          );
                                        }}
                                        placeholder={t('step2.included.minPlaceholder')}
                                        className='h-8'
                                      />
                                      <span className='self-center text-gray-500 text-sm'>
                                        {t('common.to')}
                                      </span>
                                      <Input
                                        type='number'
                                        min={dynamicField.min}
                                        max={dynamicField.max}
                                        value={
                                          typeof currentValue === 'object' &&
                                            currentValue !== null
                                            ? (
                                              currentValue as {
                                                min: number;
                                                max: number;
                                              }
                                            ).max
                                            : ''
                                        }
                                        onChange={(e) => {
                                          const newValue = {
                                            min:
                                              typeof currentValue ===
                                                'object' &&
                                                currentValue !== null
                                                ? (
                                                  currentValue as {
                                                    min: number;
                                                    max: number;
                                                  }
                                                ).min
                                                : dynamicField.min || 0,
                                            max:
                                              parseFloat(e.target.value) ||
                                              dynamicField.max ||
                                              0,
                                          };
                                          updateProfessionalInput(
                                            subproject.id,
                                            dynamicField.fieldName,
                                            newValue
                                          );
                                        }}
                                        placeholder={t('step2.included.maxPlaceholder')}
                                        className='h-8'
                                      />
                                    </div>
                                  ))}

                                {dynamicField.fieldType === 'number' && (
                                  <Input
                                    type='number'
                                    min={dynamicField.min}
                                    max={dynamicField.max}
                                    value={(currentValue as number) ?? ''}
                                    onChange={(e) => {
                                      const parsed = parseFloat(e.target.value);
                                      updateProfessionalInput(
                                        subproject.id,
                                        dynamicField.fieldName,
                                        e.target.value === '' ? undefined : (isNaN(parsed) ? undefined : parsed)
                                      );
                                    }}
                                    placeholder={
                                      ct(dynamicField.placeholder) ||
                                      t('step2.included.enterFieldPlaceholder', { field: ct(dynamicField.label) })
                                    }
                                    className='h-8'
                                  />
                                )}

                                {dynamicField.fieldType === 'text' && (
                                  <Input
                                    type='text'
                                    value={(currentValue as string) || ''}
                                    onChange={(e) =>
                                      updateProfessionalInput(
                                        subproject.id,
                                        dynamicField.fieldName,
                                        e.target.value
                                      )
                                    }
                                    placeholder={
                                      ct(dynamicField.placeholder) ||
                                      t('step2.included.enterFieldPlaceholder', { field: ct(dynamicField.label) })
                                    }
                                    className='h-8'
                                  />
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {subproject.included.filter((item) => item.name?.trim()).length < 3 && (
                    <div className='flex items-center space-x-2 text-amber-600 bg-amber-50 p-2 rounded mt-2'>
                      <AlertCircle className='w-4 h-4' />
                      <span className='text-sm'>
                        {t('step2.included.needThree')}
                      </span>
                    </div>
                  )}
                </div>

                {/* Timing */}
                <div className='rounded-lg border bg-green-50 p-3 sm:p-4'>
                  <h4 className='font-semibold mb-4 flex items-center'>
                    <Clock className='w-4 h-4 mr-2' />
                    {t('step2.timing.title')}
                  </h4>

                  <div className='grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3'>
                    <div>
                      <Label className={subproject.preparationDuration?.value === undefined ? 'text-red-500' : ''}>{t('step2.timing.preparationLabel')}</Label>
                      <div className='flex space-x-2'>
                        <Input
                          type='number'
                          min='0'
                          step='0.5'
                          value={subproject.preparationDuration?.value ?? ''}
                          className={subproject.preparationDuration?.value === undefined ? 'border-red-500' : ''}
                          onChange={(e) => {
                            const raw = e.target.value;
                            updateSubproject(subproject.id, {
                              preparationDuration: {
                                value: parseNumericInput(raw),
                                unit: resolvePreparationUnit(subproject),
                              },
                            });
                          }}
                        />
                        <Select
                          value={resolvePreparationUnit(subproject)}
                          onValueChange={(value: 'hours' | 'days') =>
                            updateSubproject(subproject.id, {
                              preparationDuration: {
                                value:
                                  subproject.preparationDuration?.value ?? 0,
                                unit: value,
                              },
                            })
                          }
                        >
                          <SelectTrigger className='w-24 shrink-0'>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value='hours'>{t('unitOptions.hours')}</SelectItem>
                            <SelectItem value='days'>{t('unitOptions.days')}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <p className='text-xs text-gray-500 mt-1'>
                        {t('step2.timing.preparationHint', { unit: durationUnitLabel(resolvePreparationUnit(subproject)) })}
                      </p>
                    </div>

                    {subproject.pricing.type === 'rfq' ? (
                      <>
                        <div>
                          <Label>{t('step2.timing.executionRangeLabel')}</Label>
                          <div className='flex flex-wrap gap-2'>
                            <Input
                              type='number'
                              min='1'
                              value={
                                subproject.executionDuration.range?.min || ''
                              }
                              onChange={(e) => {
                                const raw = e.target.value;
                                const newMin = parseNumericInput(raw);
                                const currentMax =
                                  subproject.executionDuration.range?.max;

                                const hasError =
                                  typeof newMin === 'number' &&
                                  typeof currentMax === 'number' &&
                                  newMin > currentMax;

                                updateSubproject(subproject.id, {
                                  executionDuration: {
                                    ...subproject.executionDuration,
                                    range:
                                      newMin === undefined &&
                                        currentMax === undefined
                                        ? undefined
                                        : {
                                          ...(newMin !== undefined
                                            ? { min: newMin }
                                            : {}),
                                          ...(currentMax !== undefined
                                            ? { max: currentMax }
                                            : {}),
                                        },
                                  },
                                  errors: {
                                    ...subproject.errors,
                                    executionDurationRange: hasError
                                      ? t('step2.timing.executionRangeError')
                                      : undefined,
                                  },
                                });
                              }}
                              placeholder={t('step2.included.minPlaceholder')}
                              className={`w-auto min-w-20 flex-1 basis-20 ${subproject.errors?.executionDurationRange
                                ? 'border-red-500'
                                : ''
                                }`}
                            />
                            <span className='self-center text-gray-500'>
                              {t('common.to')}
                            </span>
                            <Input
                              type='number'
                              min='1'
                              value={
                                subproject.executionDuration.range?.max || ''
                              }
                              onChange={(e) => {
                                const raw = e.target.value;
                                const newMax = parseNumericInput(raw);
                                const currentMin =
                                  subproject.executionDuration.range?.min;

                                const hasError =
                                  typeof currentMin === 'number' &&
                                  typeof newMax === 'number' &&
                                  currentMin > newMax;

                                updateSubproject(subproject.id, {
                                  executionDuration: {
                                    ...subproject.executionDuration,
                                    range:
                                      currentMin === undefined &&
                                        newMax === undefined
                                        ? undefined
                                        : {
                                          ...(currentMin !== undefined
                                            ? { min: currentMin }
                                            : {}),
                                          ...(newMax !== undefined
                                            ? { max: newMax }
                                            : {}),
                                        },
                                  },
                                  errors: {
                                    ...subproject.errors,
                                    executionDurationRange: hasError
                                      ? t('step2.timing.executionRangeError')
                                      : undefined,
                                  },
                                });
                              }}
                              placeholder={t('step2.included.maxPlaceholder')}
                              className={`w-auto min-w-20 flex-1 basis-20 ${subproject.errors?.executionDurationRange
                                ? 'border-red-500'
                                : ''
                                }`}
                            />
                            <Select
                              value={subproject.executionDuration.unit}
                              onValueChange={(value: 'hours' | 'days') =>
                                updateSubproject(subproject.id, {
                                  executionDuration: {
                                    ...subproject.executionDuration,
                                    unit: value,
                                  },
                                })
                              }
                            >
                              <SelectTrigger className='w-24 shrink-0'>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value='hours'>{t('unitOptions.hours')}</SelectItem>
                                <SelectItem value='days'>{t('unitOptions.days')}</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          {subproject.errors?.executionDurationRange && (
                            <p className='text-xs text-red-500 mt-1 flex items-center'>
                              <AlertCircle className='w-3 h-3 mr-1' />
                              {subproject.errors.executionDurationRange}
                            </p>
                          )}
                          <p className='text-xs text-gray-500 mt-1'>
                            {t('step2.timing.executionRangeHint')}
                          </p>
                        </div>

                        <div>
                          <Label>{t('step2.timing.bufferLabel')}</Label>
                          <div className='flex space-x-2'>
                            <Input
                              type='number'
                              min='0'
                              value={subproject.buffer?.value ?? ''}
                              onChange={(e) =>
                                updateSubproject(subproject.id, {
                                  buffer: e.target.value
                                    ? {
                                      value: parseNumericInput(e.target.value),
                                      unit:
                                        subproject.buffer?.unit || 'days',
                                    }
                                    : undefined,
                                })
                              }
                              placeholder='0'
                            />
                            <Select
                              value={subproject.buffer?.unit || 'days'}
                              onValueChange={(value: 'hours' | 'days') =>
                                updateSubproject(subproject.id, {
                                  buffer: subproject.buffer
                                    ? {
                                      ...subproject.buffer,
                                      unit: value,
                                    }
                                    : { value: 0, unit: value },
                                })
                              }
                            >
                              <SelectTrigger className='w-24 shrink-0'>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value='hours'>{t('unitOptions.hours')}</SelectItem>
                                <SelectItem value='days'>{t('unitOptions.days')}</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <p className='text-xs text-gray-500 mt-1'>
                            {t('step2.timing.bufferHint')}
                          </p>
                        </div>
                      </>
                    ) : (
                      <>
                        {packageDurationMode(subproject.pricing) === 'customer_hours' ? (
                        <div>
                          <Label htmlFor={`execution-${subproject.id}`}>{t('step2.timing.executionLabel')}</Label>
                          <Input
                            id={`execution-${subproject.id}`}
                            value={t('step2.timing.determinedByCustomer')}
                            readOnly
                            disabled
                          />
                          <p className='text-xs text-gray-500 mt-1'>
                            {t('step2.timing.determinedByCustomerHint')}
                          </p>
                        </div>
                        ) : (
                        <div>
                          <Label>
                            {packageDurationMode(subproject.pricing) === 'per_unit'
                              ? t('step2.timing.executionPerUnitLabel', { unit: unitDisplay(subproject.pricing.unit || unitLabel) })
                              : t('step2.timing.executionLabel')}
                          </Label>
                          <div className='flex space-x-2'>
                            <Input
                              type='number'
                              min='1'
                              value={subproject.executionDuration.value ?? ''}
                              onChange={(e) => {
                                const raw = e.target.value;
                                updateSubproject(subproject.id, {
                                  executionDuration: {
                                    ...subproject.executionDuration,
                                    value: parseNumericInput(raw),
                                  },
                                });
                              }}
                            />
                            <Select
                              value={subproject.executionDuration.unit}
                              onValueChange={(value: 'hours' | 'days') =>
                                updateSubproject(subproject.id, {
                                  executionDuration: {
                                    ...subproject.executionDuration,
                                    unit: value,
                                  },
                                })
                              }
                            >
                              <SelectTrigger className='w-24 shrink-0'>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value='hours'>{t('unitOptions.hours')}</SelectItem>
                                <SelectItem value='days'>{t('unitOptions.days')}</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          {packageDurationMode(subproject.pricing) === 'per_unit' && (
                            <p className='text-xs text-gray-500 mt-1'>
                              {t('step2.timing.executionPerUnitHint', { unit: unitDisplay(subproject.pricing.unit || unitLabel) })}
                            </p>
                          )}
                          {/* FT1 6C: a legacy unit package saved without a duration basis keeps
                              one duration for the whole booking; ask the professional to set it
                              per unit instead of multiplying it silently. */}
                          {isLegacyPerBookingUnitPackage(subproject.pricing) && (
                            <div
                              role='status'
                              data-testid={`legacy-duration-basis-${subproject.id}`}
                              className='mt-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900'
                            >
                              <p>{t('step2.timing.legacyPerBookingNotice', { unit: unitDisplay(subproject.pricing.unit || unitLabel) })}</p>
                              <Button
                                type='button'
                                size='sm'
                                variant='outline'
                                className='mt-2'
                                onClick={() => updateSubproject(subproject.id, { pricing: withPerUnitDurationBasis(subproject.pricing) })}
                              >
                                {t('step2.timing.legacyPerBookingAction', { unit: unitDisplay(subproject.pricing.unit || unitLabel) })}
                              </Button>
                            </div>
                          )}
                        </div>
                        )}

                        <div>
                          <Label>{t('step2.timing.bufferLabel')}</Label>
                          <div className='flex space-x-2'>
                            <Input
                              type='number'
                              min='0'
                              value={subproject.buffer?.value ?? ''}
                              onChange={(e) =>
                                updateSubproject(subproject.id, {
                                  buffer: e.target.value
                                    ? {
                                      value: parseNumericInput(e.target.value),
                                      unit:
                                        subproject.buffer?.unit || 'days',
                                    }
                                    : undefined,
                                })
                              }
                              placeholder='0'
                            />
                            <Select
                              value={subproject.buffer?.unit || 'days'}
                              onValueChange={(value: 'hours' | 'days') =>
                                updateSubproject(subproject.id, {
                                  buffer: subproject.buffer
                                    ? {
                                      ...subproject.buffer,
                                      unit: value,
                                    }
                                    : { value: 0, unit: value },
                                })
                              }
                            >
                              <SelectTrigger className='w-24 shrink-0'>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value='hours'>{t('unitOptions.hours')}</SelectItem>
                                <SelectItem value='days'>{t('unitOptions.days')}</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <p className='text-xs text-gray-500 mt-1'>
                            {t('step2.timing.bufferHint')}
                          </p>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Intake Meeting Duration - Only for Renovation */}
                  {data.category === 'Renovation' && (
                    <div className='mt-4 pt-4 border-t'>
                      <h5 className='font-medium mb-3'>
                        {t('step2.timing.intakeTitle')}
                      </h5>
                      <div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
                        <div>
                          <Label>{t('step2.timing.durationLabel')}</Label>
                          <div className='flex space-x-2'>
                            <Input
                              type='number'
                              min='0'
                              value={subproject.intakeDuration?.value || ''}
                              onChange={(e) =>
                                updateSubproject(subproject.id, {
                                  intakeDuration: {
                                    value: parseNumericInput(e.target.value) || 0,
                                    unit:
                                      subproject.intakeDuration?.unit ||
                                      'days',
                                    buffer: subproject.intakeDuration?.buffer,
                                  },
                                })
                              }
                              placeholder='0'
                            />
                            <Select
                              value={subproject.intakeDuration?.unit || 'days'}
                              onValueChange={(value: 'hours' | 'days') =>
                                updateSubproject(subproject.id, {
                                  intakeDuration: {
                                    value:
                                      subproject.intakeDuration?.value || 0,
                                    unit: value,
                                    buffer: subproject.intakeDuration?.buffer,
                                  },
                                })
                              }
                            >
                              <SelectTrigger className='w-24 shrink-0'>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value='hours'>{t('unitOptions.hours')}</SelectItem>
                                <SelectItem value='days'>{t('unitOptions.days')}</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                        <div>
                          <Label>{t('step2.timing.intakeBufferLabel')}</Label>
                          <Input
                            type='number'
                            min='0'
                            value={subproject.intakeDuration?.buffer || ''}
                            onChange={(e) =>
                              updateSubproject(subproject.id, {
                                intakeDuration: {
                                  value: subproject.intakeDuration?.value || 0,
                                  unit:
                                    subproject.intakeDuration?.unit || 'days',
                                  buffer: parseNumericInput(e.target.value),
                                },
                              })
                            }
                            placeholder='0'
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}

          <div className='flex justify-center pt-2'>
            <Button onClick={addSubproject} disabled={subprojects.length >= 5}>
              <Plus className='w-4 h-4 mr-2' />
              {t('step2.header.addPackage')}
            </Button>
          </div>
        </div>
      )}

      {/* Summary */}
      {subprojects.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('step2.summary.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className='overflow-x-auto'>
              <table className='w-full border-collapse'>
                <thead>
                  <tr className='border-b'>
                    <th className='text-left p-2'>{t('step2.summary.package')}</th>
                    <th className='text-left p-2'>{t('step2.summary.pricing')}</th>
                    <th className='text-left p-2'>{t('step2.summary.duration')}</th>
                    <th className='text-left p-2'>{t('step2.summary.warranty')}</th>
                    <th className='text-left p-2'>{t('step2.summary.items')}</th>
                  </tr>
                </thead>
                <tbody>
                  {subprojects.map((sub, index) => (
                    <tr key={sub.id} className='border-b'>
                      <td className='p-2 font-medium'>
                        {sub.name || t('step2.packageTitle', { index: index + 1 })}
                      </td>
                      <td className='p-2'>
                        {sub.pricing.type === 'fixed' &&
                          sub.pricing.amount && (
                            <div>
                              <div>{t('step2.summary.fixedTotal', { price: formatMoney(sub.pricing.amount) })}</div>
                              {(commissionPercent ?? 0) > 0 && (
                                <div className='text-xs text-blue-600'>{t('step2.summary.customerPrice', { price: formatMoney(customerPrice(sub.pricing.amount)) })}</div>
                              )}
                            </div>
                          )}
                        {sub.pricing.type === 'unit' &&
                          sub.pricing.amount && (
                            <div>
                              <div>{t('step2.summary.unitPrice', { price: formatMoney(sub.pricing.amount), unit: unitDisplayLabel })}{sub.pricing.minOrderQuantity
                                ? ` ${t('step2.summary.minQuantity', { quantity: sub.pricing.minOrderQuantity })}`
                                : ''
                              }</div>
                              {(commissionPercent ?? 0) > 0 && (
                                <div className='text-xs text-blue-600'>{t('step2.summary.customerPricePerUnit', { price: formatMoney(customerPrice(sub.pricing.amount)), unit: unitDisplayLabel })}</div>
                              )}
                            </div>
                          )}
                        {sub.pricing.type === 'rfq' && (
                          <div>
                            <div>
                              {t('step2.summary.quoteRequired')}
                              {sub.pricing.priceRange?.min != null &&
                                sub.pricing.priceRange?.max != null && (
                                  <span className='text-gray-500 text-sm ml-1'>
                                    {t('step2.summary.range', {
                                      min: formatMoney(sub.pricing.priceRange.min),
                                      max: formatMoney(sub.pricing.priceRange.max),
                                    })}
                                  </span>
                                )}
                            </div>
                            {(commissionPercent ?? 0) > 0 && (sub.pricing.priceRange?.min != null || sub.pricing.priceRange?.max != null) && (
                              <div className='text-xs text-blue-600'>
                                {t('step2.summary.customerRange', {
                                  min: sub.pricing.priceRange?.min != null ? formatMoney(customerPrice(sub.pricing.priceRange.min)) : '...',
                                  max: sub.pricing.priceRange?.max != null ? formatMoney(customerPrice(sub.pricing.priceRange.max)) : '...',
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="p-2">
                        {sub.pricing.type === 'rfq' ? (
                          (() => {
                            const r = sub.executionDuration.range;
                            const unit = durationUnitLabel(sub.executionDuration.unit);
                            if (r?.min != null && r?.max != null) {
                              return t('step2.summary.durationRange', { min: r.min, max: r.max, unit });
                            } else if (r?.min != null) {
                              return t('step2.summary.durationFrom', { min: r.min, unit });
                            } else if (r?.max != null) {
                              return t('step2.summary.durationTo', { max: r.max, unit });
                            }
                            return sub.executionDuration.value != null
                              ? t('step2.summary.durationValue', { value: sub.executionDuration.value, unit })
                              : <span className='text-gray-400 italic'>{t('step2.summary.notSet')}</span>;
                          })()
                        ) : packageDurationMode(sub.pricing) === 'customer_hours' ? (
                          t('step2.timing.determinedByCustomer')
                        ) : sub.executionDuration.value != null ? (
                          packageDurationMode(sub.pricing) === 'per_unit'
                            ? t('step2.summary.durationPerUnit', {
                              value: sub.executionDuration.value,
                              unit: durationUnitLabel(sub.executionDuration.unit),
                              pricingUnit: unitDisplay(sub.pricing.unit || unitLabel),
                            })
                            : t('step2.summary.durationValue', {
                              value: sub.executionDuration.value,
                              unit: durationUnitLabel(sub.executionDuration.unit),
                            })
                        ) : (
                          <span className='text-gray-400 italic'>{t('step2.summary.notSet')}</span>
                        )}
                      </td>
                      <td className='p-2'>
                        {sub.warrantyPeriod.value === 0
                          ? t('step2.summary.noWarranty')
                          : `${sub.warrantyPeriod.value} ${t(sub.warrantyPeriod.unit === 'months' ? 'unitLabels.months' : 'unitLabels.years')}`}
                      </td>
                      <td className='p-2'>{t('step2.summary.itemsCount', { count: sub.included.length })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {subprojects.some(
              (s) => s.pricing.type === 'fixed' && s.pricing.amount
            ) && (
                <div className='mt-4 p-4 bg-blue-50 rounded-lg'>
                  <div className='flex items-center space-x-2'>
                    <Info className='w-4 h-4 text-blue-600' />
                    <span className='font-medium text-blue-900'>
                      {t('step2.summary.totalFixed', { total: formatMoney(Number(calculateTotalPrice().toFixed(2))) })}
                      {(commissionPercent ?? 0) > 0 && (
                        <span className='text-blue-600 ml-2'>
                          {t('step2.summary.customerSeesTotal', { price: formatMoney(Number(customerPrice(calculateTotalPrice()).toFixed(2))) })}
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              )}
          </CardContent>
        </Card>
      )}
    </div>
  );
});

export default Step2Subprojects;
