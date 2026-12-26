'use client';

import React from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { MapPin, ArrowRight, Calendar, Star } from 'lucide-react';
import StartChatButton from '@/components/chat/StartChatButton';
import FavoriteButton from '@/components/favorites/FavoriteButton';
import { useCurrency } from '@/contexts/CurrencyContext';
import { CurrencySymbol } from '@/components/currency/CurrencySymbol';
import ProfileImage from '@/components/ProfileImage';
import { useCatalogNames } from '@/lib/catalog/catalogNames';

interface ProfessionalCardProps {
  professional: {
    _id: string;
    name: string;
    username?: string;
    businessInfo?: {
      description?: string;
      city?: string;
      country?: string;
    };
    hourlyRate?: number;
    currency?: string;
    serviceCategories?: string[];
    profileImage?: string;
    availability?: boolean;
    avgRating?: number;
    totalReviews?: number;
  };
  initialFavorited?: boolean;
  onFavoriteToggled?: (favorited: boolean, count: number) => void;
}

const ProfessionalCard = ({ professional, initialFavorited, onFavoriteToggled }: ProfessionalCardProps) => {
  const t = useTranslations('search');
  const { serviceName } = useCatalogNames();
  const { formatPrice } = useCurrency();
  const displayName = professional.username || professional.name;
  const location = [professional.businessInfo?.city, professional.businessInfo?.country]
    .filter(Boolean)
    .join(', ');

  return (
    <Card className="group overflow-hidden shadow-md hover:shadow-xl transition-all duration-300 border-gray-200 flex flex-col h-full">
      {/* Avatar/Image Section */}
      <div className="relative h-48 bg-gradient-to-br from-blue-100 to-purple-100 flex items-center justify-center">
        <ProfileImage
          src={professional.profileImage}
          alt={displayName}
          className="w-full h-full object-cover"
          fallback={
            <div className="w-24 h-24 rounded-full bg-blue-500 flex items-center justify-center text-white text-3xl font-bold">
              {displayName.charAt(0).toUpperCase()}
            </div>
          }
        />
        {professional.availability && (
          <Badge className="absolute top-3 left-3 bg-green-500 text-white">
            <Calendar className="w-3 h-3 mr-1" />
            {t('professionalCard.available')}
          </Badge>
        )}
        <div className="absolute top-3 right-3">
          <FavoriteButton
            targetType="professional"
            targetId={professional._id}
            initialFavorited={initialFavorited}
            size="sm"
            onToggled={onFavoriteToggled}
          />
        </div>
      </div>

      {/* Content Section */}
      <CardContent className="p-5 flex flex-col flex-grow">
        <div className="flex-grow">
          <h3 className="text-xl font-bold text-gray-900 group-hover:text-blue-600 transition-colors mb-1">
            {displayName}
          </h3>
          {professional.username && professional.name !== professional.username && (
            <p className="text-sm text-gray-500 mb-1">{professional.name}</p>
          )}

          {/* Rating */}
          {professional.avgRating != null && professional.avgRating > 0 && (
            <div className="flex items-center gap-1.5 mb-3">
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className={`h-3.5 w-3.5 ${
                      star <= Math.round(professional.avgRating!)
                        ? "fill-yellow-400 text-yellow-400"
                        : "text-gray-200"
                    }`}
                  />
                ))}
              </div>
              <span className="text-sm font-medium text-gray-700">{professional.avgRating!.toFixed(1)}</span>
              {professional.totalReviews != null && (
                <span className="text-xs text-gray-400">({professional.totalReviews})</span>
              )}
            </div>
          )}

          {professional.businessInfo?.description && (
            <p className="text-sm text-gray-600 mb-4 line-clamp-2">
              {professional.businessInfo.description}
            </p>
          )}

          {/* Services */}
          {professional.serviceCategories && professional.serviceCategories.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-4">
              {professional.serviceCategories.slice(0, 3).map((service, idx) => (
                <Badge key={idx} variant="secondary" className="text-xs">
                  {serviceName(service)}
                </Badge>
              ))}
              {professional.serviceCategories.length > 3 && (
                <Badge variant="secondary" className="text-xs">
                  +{professional.serviceCategories.length - 3}
                </Badge>
              )}
            </div>
          )}
        </div>

        {/* Footer Info */}
        <div className="space-y-2 pt-4 border-t border-gray-200">
          {location && (
            <div className="flex items-center gap-2 text-sm text-gray-600">
              <MapPin className="w-4 h-4 text-gray-400" />
              <span>{location}</span>
            </div>
          )}

          {professional.hourlyRate && (
            <div className="flex items-center gap-2 text-sm font-semibold text-gray-900">
              <CurrencySymbol className="w-4 h-4 text-gray-400" />
              <span>
                {t('professionalCard.perHour', { price: formatPrice(professional.hourlyRate) })}
              </span>
            </div>
          )}
        </div>

        {/* CTA Buttons */}
        <div className="mt-4 grid grid-cols-1 gap-2">
          <Button asChild className="w-full" variant="default">
            <Link href={`/professional/${professional._id}`}>
              {t('professionalCard.viewProfile')} <ArrowRight className="w-4 h-4 ml-2" />
            </Link>
          </Button>
          <StartChatButton
            professionalId={professional._id}
            label={t('professionalCard.startChat')}
            className="w-full"
          />
        </div>
      </CardContent>
    </Card>
  );
};

export default ProfessionalCard;
