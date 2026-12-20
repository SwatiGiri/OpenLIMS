import { createElement } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { Site } from '../src/landing/site'

const root = document.getElementById('root')
const variant = import.meta.env.DEV
  ? new URLSearchParams(location.search).get('view')
  : null
const page = createElement(Site, { variant })
if (root.hasChildNodes() && !variant) hydrateRoot(root, page)
else createRoot(root).render(page)
