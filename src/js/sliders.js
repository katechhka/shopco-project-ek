import Swiper from 'swiper';
import { Navigation, A11y, Keyboard } from 'swiper/modules';
import 'swiper/css';

export function initReviews(section) {
  const slider = section.querySelector('.reviews__slider');
  if (!slider || slider.swiper) return;

  new Swiper(slider, {
    modules: [Navigation, A11y, Keyboard],
    slidesPerView: 1,
    spaceBetween: 20,
    rewind: true,
    speed: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 550,
    keyboard: { enabled: true, onlyInViewport: true },
    navigation: {
      prevEl: section.querySelector('.--prev'),
      nextEl: section.querySelector('.--next'),
    },
    breakpoints: {
      768: { slidesPerView: 2 },
      1280: { slidesPerView: 3 },
    },
  });
}
