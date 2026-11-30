import { useCatalogNames } from '@/lib/catalog/catalogNames';
import { translatedLabel } from '@/lib/contentTranslations';
import { useContentText } from '@/components/i18n/ContentTranslationsProvider';
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { MapPin, ArrowRight, Clock, ChevronLeft, ChevronRight, Calendar, Star } from 'lucide-react';
import { isQualityCertificate, getCertificateGradient, formatPriceModelLabel } from '@/lib/projectHighlights';
import { formatUtcViewerLabel, formatWindowUtcViewer, getViewerTimezone } from '@/lib/timezoneDisplay';
import { getAdminTagStyle, formatAdminTagLabel } from '@/lib/professionalLevel';
import TierBadge from '@/components/dashboard/TierBadge';
import { useTierColors } from '@/lib/tierColors';
import type { PublicProfessionalDto } from '@/types/project';
import FavoriteButton from '@/components/favorites/FavoriteButton';
import { useCurrency } from '@/contexts/CurrencyContext';
import { useFormatLocale } from '@/lib/i18n/useFormatLocale';
import PackageDurationLabel from '@/components/search/PackageDurationLabel';
import { projectDurationParts } from '@/lib/packageDuration';
import ProfileImage from '@/components/ProfileImage';

const PRICE_MODEL_KEYS = {
  fixed: 'priceModels.fixed',
  unit: 'priceModels.unit',
  rfq: 'priceModels.rfq',
  hour: 'priceModels.hour',
  day: 'priceModels.day',
  meter: 'priceModels.meter',
  m2: 'priceModels.m2',
  room: 'priceModels.room',
} as const;

const UNIT_SUFFIX_KEYS = {
  hour: 'units.hourSuffix',
  day: 'units.daySuffix',
  meter: 'units.meterSuffix',
  m2: 'units.m2Suffix',
  room: 'units.roomSuffix',
  unit: 'units.unitSuffix',
} as const;

const PROFESSIONAL_LEVEL_KEYS = {
  new: 'professionalLevels.new',
  'level 1': 'professionalLevels.level1',
  'level 2': 'professionalLevels.level2',
  'level 3': 'professionalLevels.level3',
  expert: 'professionalLevels.expert',
} as const;

const ADMIN_TAG_KEYS = {
  verified: 'adminTags.verified',
  'our choice': 'adminTags.ourChoice',
} as const;

interface ProjectCardProps {
  customerPrice: (value: number) => number;
  originalPrice?: (value: number) => number;
  initialFavorited?: boolean;
  onFavoriteToggled?: (favorited: boolean, count: number) => void;
  project: {
    _id: string;
    title: string;
    description: string;
    category: string;
    service: string;
    areaOfWork?: string;
    services?: Array<{
      service?: string;
      areaOfWork?: string;
    }>;
    timeMode?: 'hours' | 'days' | 'mixed';
    executionDuration?: {
      value: number;
      unit: 'hours' | 'days';
    };
    bufferDuration?: {
      value: number;
      unit: 'hours' | 'days';
    };
    pricing?: {
      type: 'fixed' | 'unit' | 'rfq';
      customerAmount?: number;
      customerPriceRange?: { min: number; max: number };
    };
    priceModel?: string;
    certifications?: Array<{
      name: string;
      fileUrl: string;
    }>;
    media?: {
      images?: string[];
      video?: string;
    };
    professionalId?: PublicProfessionalDto;
    projectAvgRating?: number;
    projectTotalReviews?: number;
    subprojects?: Array<{
      name: string;
      description: string;
      pricing: {
        type: 'fixed' | 'unit' | 'rfq';
        customerAmount?: number;
        customerPriceRange?: { min: number; max: number };
        unit?: string;
        durationBasis?: 'per_booking' | 'per_unit';
      };
      // Customer-set hourly packages store no value: the customer picks the hours.
      executionDuration?: {
        value?: number;
        unit: 'hours' | 'days';
      };
      warrantyPeriod?: {
        value: number;
        unit: 'months' | 'years';
      };
      projectType?: string[];
      included?: Array<{
        name?: string;
        description?: string;
      }>;
      firstAvailableDate?: string | null;
    }>;
    firstAvailableDate?: string | null;
    scheduleTimeZone?: string | null;
    firstAvailableWindow?: {
      start: string;
      end: string;
    } | null;
    shortestThroughputWindow?: {
      start: string;
      end: string;
    } | null;
  };
}

const ProjectCard = ({ customerPrice, originalPrice, project, initialFavorited, onFavoriteToggled }: ProjectCardProps) => {
  const t = useTranslations('search');
  const { categoryName, serviceName } = useCatalogNames();
  const ct = useContentText();
  const { formatPrice } = useCurrency();
  const { intl } = useFormatLocale();
  const { levelColor } = useTierColors();
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [viewerTimeZone, setViewerTimeZone] = useState('UTC');
  const formatAmount = (value: number) => formatPrice(customerPrice(value));
  const formatOriginalAmount = (value: number) =>
    originalPrice ? formatPrice(originalPrice(value)) : null;
  const hasDiscount = (value: number) =>
    !!originalPrice && originalPrice(value) - customerPrice(value) >= 0.01;
  const priceModelLabel = (value?: string | null) => {
    if (!value) return '';
    const key = PRICE_MODEL_KEYS[value.toLowerCase() as keyof typeof PRICE_MODEL_KEYS];
    return key ? t(key) : translatedLabel(ct, value, formatPriceModelLabel);
  };
  const perUnitSuffix = () => {
    const model = project.priceModel?.toLowerCase();
    if (model) {
      const key = UNIT_SUFFIX_KEYS[model as keyof typeof UNIT_SUFFIX_KEYS];
      return key ? t(key) : `/${translatedLabel(ct, project.priceModel ?? model, formatPriceModelLabel)}`;
    }
    return t('units.unitSuffix');
  };
  const professional = project.professionalId;
  const professionalName = professional?.username || professional?.name || t('projectCard.professionalFallback');
  const location = [professional?.businessInfo?.city, professional?.businessInfo?.country]
    .filter(Boolean)
    .join(', ');
  const extraTagCount = Math.max(0, (professional?.adminTags?.length ?? 0) - 2);
  const qualityCertificates = (project.certifications || []).filter((cert) => isQualityCertificate(cert.name));

  const images = project.media?.images || [];
  const hasMultipleImages = images.length > 1;

  useEffect(() => {
    setViewerTimeZone(getViewerTimezone());
  }, []);

  // Pre-compute timezone labels for first available date and windows
  // The bookable day is a day in the professional's schedule zone (the zone
  // the booking wizard plans in); formatting it in the viewer's zone shows the
  // previous day for viewers west of it.
  const cardTimeZone = project.scheduleTimeZone || 'Europe/Brussels';
  const firstAvailableDateLabels = formatUtcViewerLabel(project.firstAvailableDate, viewerTimeZone);
  const firstAvailableWindowLabels = formatWindowUtcViewer(project.firstAvailableWindow, viewerTimeZone);

  const getProjectDuration = () => {
    // FT4-4.1: the plural `count` must be a number. The buffer used to be
    // folded in as a "2+1" string, which the formatter printed as
    // "NaN hours"; execution and buffer are now two numeric labels.
    const parts = projectDurationParts(project.executionDuration, project.bufferDuration);
    if (!parts) return null;
    const label = (part: { count: number; unit: 'hours' | 'days' }) =>
      t(part.unit === 'days' ? 'units.days' : 'units.hours', { count: part.count });
    const execution = label(parts.execution);
    return parts.buffer
      ? t('projectCard.durationWithBuffer', { execution, buffer: label(parts.buffer) })
      : execution;
  };

  const renderSubprojectPrice = (pricing: { type: string; customerAmount?: number; customerPriceRange?: { min: number; max: number } }) => {
    const amount = pricing.customerAmount;

    if (pricing.type === 'fixed' && amount != null && Number.isFinite(amount)) {
      if (hasDiscount(amount)) {
        return (
          <span className="flex items-baseline gap-1">
            <span className="text-gray-400 line-through text-[9px]">{formatOriginalAmount(amount)}</span>
            <span>{formatAmount(amount)}</span>
          </span>
        );
      }
      return formatAmount(amount);
    }
    if (pricing.type === 'unit') {
      const perUnit = perUnitSuffix();
      if (
        pricing.customerPriceRange &&
        Number.isFinite(pricing.customerPriceRange.min) &&
        Number.isFinite(pricing.customerPriceRange.max)
      ) {
        return `${formatAmount(pricing.customerPriceRange.min)}-${formatAmount(pricing.customerPriceRange.max)}${perUnit}`;
      }
      if (amount != null && Number.isFinite(amount)) {
        if (hasDiscount(amount)) {
          return (
            <span className="flex items-baseline gap-1">
              <span className="text-gray-400 line-through text-[9px]">{formatOriginalAmount(amount)}</span>
              <span>{formatAmount(amount)}{perUnit}</span>
            </span>
          );
        }
        return `${formatAmount(amount)}${perUnit}`;
      }
    }
    if (pricing.type === 'rfq') {
      return t('projectCard.rfq');
    }
    return t('projectCard.contact');
  };

  const handlePrevImage = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setCurrentImageIndex((prev) => (prev > 0 ? prev - 1 : images.length - 1));
  };

  const handleNextImage = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setCurrentImageIndex((prev) => (prev < images.length - 1 ? prev + 1 : 0));
  };

  const currentImage = images[currentImageIndex];

  return (
    <Card className="group overflow-hidden shadow-md hover:shadow-xl transition-all duration-300 border-gray-200 flex flex-col h-full">
      {/* Image Section with Carousel */}
      <div className="relative h-48 bg-gradient-to-br from-blue-50 to-purple-50">
        {currentImage ? (
          <img
            src={currentImage}
            alt={ct(project.title)}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <div className="text-sm text-gray-500" aria-label={t('projectCard.noPreview')}>
              {t('projectCard.noPreview')}
            </div>
          </div>
        )}

        {/* Category Badge */}
        <Badge className="absolute top-3 right-14 bg-blue-600 text-white">
          {categoryName(project.category)}
        </Badge>
        <div className="absolute top-3 right-3">
          <FavoriteButton
            targetType="project"
            targetId={project._id}
            initialFavorited={initialFavorited}
            size="sm"
            onToggled={onFavoriteToggled}
          />
        </div>

        {/* First Available Date Badge */}
        {project.firstAvailableDate && (
          <Badge className="absolute top-3 left-3 bg-emerald-600 text-white flex items-center gap-1">
            <Calendar className="w-3 h-3" />
            {new Date(project.firstAvailableDate).toLocaleDateString(intl, {
              timeZone: cardTimeZone,
              month: 'short',
              day: 'numeric',
            })}
          </Badge>
        )}

        {/* Navigation Arrows - Only show if there are multiple images */}
        {hasMultipleImages && (
          <>
            <button
              onClick={handlePrevImage}
              className="absolute left-2 top-1/2 -translate-y-1/2 bg-white/90 hover:bg-white text-gray-800 rounded-full p-1.5 shadow-md opacity-0 group-hover:opacity-100 transition-opacity duration-200"
              aria-label={t('projectCard.previousImage')}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={handleNextImage}
              className="absolute right-2 top-1/2 -translate-y-1/2 bg-white/90 hover:bg-white text-gray-800 rounded-full p-1.5 shadow-md opacity-0 group-hover:opacity-100 transition-opacity duration-200"
              aria-label={t('projectCard.nextImage')}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </>
        )}

        {/* Image Indicators - Only show if there are multiple images */}
        {hasMultipleImages && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-1.5">
            {images.map((_, idx) => (
              <button
                key={idx}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setCurrentImageIndex(idx);
                }}
                className={`w-1.5 h-1.5 rounded-full transition-all duration-200 ${idx === currentImageIndex
                  ? 'bg-white w-4'
                  : 'bg-white/60 hover:bg-white/80'
                  }`}
                aria-label={t('projectCard.goToImage', { index: idx + 1 })}
              />
            ))}
          </div>
        )}
      </div>

      {/* Content Section */}
      <CardContent className="p-5 flex flex-col flex-grow">
        <div className="flex-grow">
          <h3 className="text-xl font-bold text-gray-900 group-hover:text-blue-600 transition-colors mb-2 line-clamp-2">
            {ct(project.title)}
          </h3>

          {project.projectAvgRating != null && project.projectAvgRating > 0 && (
            <div className="flex items-center gap-1 mb-3">
              <div className="flex gap-0.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className={`h-4 w-4 ${
                      star <= Math.round(project.projectAvgRating!)
                        ? 'fill-yellow-400 text-yellow-400'
                        : 'text-gray-200'
                    }`}
                  />
                ))}
              </div>
              <span className="text-sm font-semibold text-gray-700">{project.projectAvgRating.toFixed(1)}</span>
              {project.projectTotalReviews != null && (
                <span className="text-xs text-gray-400">({project.projectTotalReviews})</span>
              )}
            </div>
          )}

          <p className="text-sm text-gray-600 mb-4 line-clamp-3">
            {ct(project.description)}
          </p>

          <div className="flex flex-wrap gap-2 mb-4">
            <Badge variant="outline" className="text-xs">
              {serviceName(project.service)}
            </Badge>
            {project.priceModel && (
              <Badge className="text-xs bg-gradient-to-r from-blue-600 to-cyan-500 text-white border-0">
                {priceModelLabel(project.priceModel)}
              </Badge>
            )}
            {qualityCertificates.slice(0, 3).map((cert, idx) => (
              <span
                key={`${cert.name}-${idx}`}
                className={`text-xs py-1 px-2 rounded-full text-white font-semibold bg-gradient-to-r ${getCertificateGradient(cert.name)}`}
              >
                {cert.name}
              </span>
            ))}
            {qualityCertificates.length > 3 && (
              <Badge variant="secondary" className="text-xs">
                {t('projectCard.moreCertificates', { count: qualityCertificates.length - 3 })}
              </Badge>
            )}
          </div>
        </div>

        {/* Project Duration & Availability */}
        {(getProjectDuration() || firstAvailableDateLabels || firstAvailableWindowLabels) && (
          <div className="space-y-2 mb-3 text-sm text-gray-700">
            {getProjectDuration() && (
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-blue-600" />
                <span className="font-medium">{t('projectCard.duration', { duration: getProjectDuration() ?? '' })}</span>
              </div>
            )}
            {/* ProjectCard doesn't display First Available explicitly here besides the badge, so we'll just leave it clean */}
          </div>
        )}

        {/* Subprojects/Packages */}
        {project.subprojects && project.subprojects.length > 0 && (
          <div className="mb-4">
            <p className="text-xs font-semibold text-gray-700 mb-2">{t('projectCard.availablePackages')}</p>
            <div className="space-y-2">
              {project.subprojects.slice(0, 3).map((subproject, idx) => (
                <div key={idx} className="flex items-center justify-between p-2 bg-gray-50 rounded text-xs border border-gray-200">
                  <div className="flex-1 min-w-0 mr-2">
                    <p className="font-medium text-gray-900 truncate">{ct(subproject.name)}</p>
                    <div className="flex flex-wrap items-center gap-x-2 text-[10px] text-gray-500">
                      <PackageDurationLabel subproject={subproject} />
                      {subproject.warrantyPeriod && (
                        <span>
                          {t('projectCard.warranty', {
                            duration: t(subproject.warrantyPeriod.unit === 'years' ? 'units.years' : 'units.months', { count: subproject.warrantyPeriod.value }),
                          })}
                        </span>
                      )}
                    </div>
                    {subproject.firstAvailableDate && (
                      <p className="text-[10px] text-emerald-600 font-medium flex items-center gap-1 mt-0.5">
                        <Calendar className="w-3 h-3" />
                        {t('projectCard.available', {
                          date: new Date(subproject.firstAvailableDate).toLocaleDateString(intl, {
                            timeZone: cardTimeZone,
                            month: 'short',
                            day: 'numeric',
                          }),
                        })}
                      </p>
                    )}
                  </div>
                  <Badge variant={subproject.pricing.type === 'rfq' ? 'outline' : 'default'} className="text-[10px] px-2 py-0.5 shrink-0">
                    {renderSubprojectPrice(subproject.pricing)}
                  </Badge>
                </div>
              ))}
              {project.subprojects.length > 3 && (
                <p className="text-[10px] text-gray-500 text-center">
                  {t('projectCard.morePackages', { count: project.subprojects.length - 3 })}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Professional Info */}
        {professional && (
          <div className="pt-3 border-t border-gray-200 mt-auto">
            <div className="flex items-center gap-3">
              <ProfileImage
                src={professional.profileImage}
                alt={professionalName}
                className="w-8 h-8 rounded-full object-cover"
                fallback={
                  <div className="w-8 h-8 rounded-full bg-blue-500 flex items-center justify-center text-white text-xs font-bold">
                    {professionalName.charAt(0).toUpperCase()}
                  </div>
                }
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="text-xs font-semibold text-gray-900 truncate">
                    {professionalName}
                  </p>
                  {professional?.professionalLevel && (
                    <TierBadge
                      level={PROFESSIONAL_LEVEL_KEYS[professional.professionalLevel.toLowerCase() as keyof typeof PROFESSIONAL_LEVEL_KEYS]
                        ? t(PROFESSIONAL_LEVEL_KEYS[professional.professionalLevel.toLowerCase() as keyof typeof PROFESSIONAL_LEVEL_KEYS])
                        : professional.professionalLevel}
                      color={levelColor(professional.professionalLevel)}
                      className="text-[9px] px-1.5 py-0"
                    />
                  )}
                  {(professional?.adminTags || []).slice(0, 2).map((tag) => (
                    <Badge
                      key={tag}
                      variant="outline"
                      className={`text-[9px] px-1.5 py-0 ${getAdminTagStyle(tag)}`}
                    >
                      {ADMIN_TAG_KEYS[tag.toLowerCase() as keyof typeof ADMIN_TAG_KEYS]
                        ? t(ADMIN_TAG_KEYS[tag.toLowerCase() as keyof typeof ADMIN_TAG_KEYS])
                        : formatAdminTagLabel(tag)}
                    </Badge>
                  ))}
                  {extraTagCount > 0 && (
                    <span className="text-[9px] text-gray-400">+{extraTagCount}</span>
                  )}
                </div>
                {location && (
                  <div className="flex items-center gap-1 text-[10px] text-gray-500">
                    <MapPin className="w-3 h-3" />
                    <span className="truncate">{location}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* CTA Button */}
        <Button asChild className="w-full mt-4" variant="default">
          <Link href={`/projects/${project._id}`}>
            {t('projectCard.viewProject')} <ArrowRight className="w-4 h-4 ml-2" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
};

export default ProjectCard;
