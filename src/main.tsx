import '@fontsource-variable/hanken-grotesk'
import '@fontsource-variable/unbounded'
import './styles.css'
import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'motion/react'
import { isPublicStockPath } from './lib/stock-share'

const Page = isPublicStockPath(location.pathname)
  ? lazy(() => import('./screens/PublicStock'))
  : lazy(() => import('./App').then(({ App }) => ({ default: App })))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <Suspense
        fallback={
          <p className="p-6" role="status">
            Loading…
          </p>
        }
      >
        <Page />
      </Suspense>
    </MotionConfig>
  </StrictMode>,
)
