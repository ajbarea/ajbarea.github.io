import type { Project } from '~/types'

export const projects: Project[] = [
  {
    id: 'ariadne',
    title: 'Ariadne',
    technologies: [
      'Python',
      'Claude Agent SDK',
      'MCP',
      'Neo4j',
      'Postgres',
      'OpenTelemetry',
      'Jaeger',
      'uv'
    ],
    types: ['ai-ml'],
    thumbnailUrl: '/images/projects/ariadne.webp',
    screenshots: ['/images/projects/screenshots/ariadne.webp'],
    docsUrl: 'https://ajbarea.github.io/ariadne/',
    githubUrl: 'https://github.com/ajbarea/ariadne',
    featured: true
  },
  {
    id: 'kourai-khryseai',
    title: 'Kourai Khryseai',
    technologies: [
      'Python',
      'Claude',
      'A2A Protocol',
      'MCP',
      'RealtimeTTS',
      'OpenTelemetry',
      'Jaeger',
      'Prometheus',
      'SQLite',
      'pygame-ce',
      "Ren'Py",
      'uv'
    ],
    types: ['ai-ml', 'full-stack'],
    thumbnailUrl: '/images/projects/kourai-khryseai.webp',
    screenshots: ['/images/projects/screenshots/kourai-khryseai.webp'],
    docsUrl: 'https://ajbarea.github.io/kourai-khryseai/',
    githubUrl: 'https://github.com/ajbarea/kourai-khryseai',
    youtubeUrl: 'https://youtu.be/m5_-WdJdzL4',
    featured: true
  },
  {
    id: 'velocity-fl',
    title: 'Velocity-FL',
    technologies: [
      'Rust',
      'Python',
      'PyTorch',
      'HuggingFace',
      'FastMCP',
      'Prefab UI',
      'Typer',
      'maturin',
      'Zensical',
      'uv'
    ],
    types: ['ai-ml', 'federated-learning'],
    thumbnailUrl: '/images/projects/velocity-fl.webp',
    screenshots: ['/images/projects/screenshots/velocity-fl.webp'],
    docsUrl: 'https://ajbarea.github.io/velocity-fl/',
    githubUrl: 'https://github.com/ajbarea/velocity-fl',
    featured: true
  },
  {
    id: 'security-eval',
    title: 'Security Evaluation System',
    technologies: ['Python', 'FastAPI', 'CLIPS', 'PyTorch', 'Next.js'],
    types: ['ai-ml', 'federated-learning', 'full-stack'],
    thumbnailUrl: '/images/projects/ses.webp',
    screenshots: ['/images/projects/screenshots/ses.webp'],
    githubUrl: 'https://github.com/ajbarea/ses',
    featured: true
  },
  {
    id: 'phalanx-fl',
    title: 'Phalanx-FL',
    technologies: [
      'Python',
      'Flower',
      'PyTorch',
      'Hugging Face PEFT',
      'OpenTelemetry',
      'Jaeger',
      'uv'
    ],
    types: ['ai-ml', 'federated-learning'],
    thumbnailUrl: '/images/projects/phalanx-fl.webp',
    screenshots: ['/images/projects/screenshots/phalanx-fl.webp'],
    docsUrl: 'https://ajbarea.github.io/phalanx-fl/',
    githubUrl: 'https://github.com/ajbarea/phalanx-fl',
    youtubeUrl: 'https://youtu.be/UtOHEHz2pWw',
    featured: true
  },
  {
    id: 'pharos',
    title: 'Pharos',
    technologies: ['Python', 'NumPy', 'scikit-learn', 'OpenTelemetry', 'uv'],
    types: ['ai-ml', 'federated-learning'],
    thumbnailUrl: '/images/projects/pharos.webp',
    screenshots: ['/images/projects/screenshots/pharos.webp'],
    demoUrl: 'https://ajbarea.github.io/pharos/explorer/',
    docsUrl: 'https://ajbarea.github.io/pharos/',
    githubUrl: 'https://github.com/ajbarea/pharos',
    featured: true
  },
  {
    id: 'techne',
    title: 'Techne',
    technologies: ['Claude Code', 'Python', 'TOML', 'Bash'],
    types: ['ai-ml'],
    thumbnailUrl: '/images/projects/techne.webp',
    screenshots: ['/images/projects/screenshots/techne.webp'],
    docsUrl: 'https://ajbarea.github.io/techne/',
    githubUrl: 'https://github.com/ajbarea/techne',
    featured: true
  },
  {
    id: 'robot-navigation-rl',
    title: 'Robot Navigation with RL',
    technologies: ['Python', 'PyTorch', 'NumPy', 'Matplotlib', 'Webots', 'Q-learning', 'DQN'],
    types: ['ai-ml', 'robotics'],
    thumbnailUrl: '/images/projects/robot.webp',
    screenshots: ['/images/projects/screenshots/robot.webp'],
    githubUrl: 'https://github.com/ajbarea/goal-seeker-ai',
    featured: true
  },
  {
    id: 'intellifl',
    title: 'InteFL',
    technologies: ['Python', 'PyTorch', 'Flower', 'Federated Learning'],
    types: ['ai-ml', 'federated-learning'],
    thumbnailUrl: '/images/projects/intellifl.webp',
    screenshots: ['/images/projects/screenshots/intellifl.webp'],
    githubUrl: 'https://github.com/dmitrykoro/fl-execution-framework',
    youtubeUrl: 'https://youtu.be/2Q3Fv6Df3gU',
    featured: true
  },
  {
    id: 'ldqis',
    title: 'LDQIS Lab Website',
    technologies: ['Astro', 'Tailwind 4', 'Sveltia CMS', 'TypeScript', 'GitHub Pages'],
    types: ['full-stack'],
    thumbnailUrl: '/images/projects/ldqis.webp',
    screenshots: ['/images/projects/screenshots/ldqis.webp'],
    demoUrl: 'https://dataqualitylabs.com/',
    githubUrl: 'https://github.com/ldqis/ldqis',
    featured: true
  },
  {
    id: 'control-mobile-robots',
    title: 'Control of Mobile Robots',
    technologies: ['Python', 'Webots', 'Robotics', 'Localization', 'Path Planning'],
    types: ['robotics'],
    thumbnailUrl: '/images/projects/control-robots.webp',
    screenshots: ['/images/projects/screenshots/control-robots.webp'],
    githubUrl: 'https://github.com/ajbarea/control-of-mobile-robots',
    youtubeUrl: 'https://www.youtube.com/playlist?list=PLmQVFU1FBDddYV_4IRW1zfXH6CAKuZjIM',
    featured: true
  },
  {
    id: 'orchestrate-triage',
    title: 'Orchestrate Triage',
    technologies: ['Claude Opus 4.7', 'Python', 'Pydantic', 'Anthropic Message Batches API', 'uv'],
    types: ['ai-ml', 'hackathon'],
    thumbnailUrl: '/images/projects/triage.webp',
    screenshots: ['/images/projects/screenshots/triage.webp'],
    docsUrl: 'https://ajbarea.github.io/orchestrate-triage/',
    githubUrl: 'https://github.com/ajbarea/orchestrate-triage'
  },
  {
    id: 'bioradio-music',
    title: 'EMG-to-MIDI Music',
    technologies: ['Python', 'BioRadio (EMG/EEG)', 'Lab Streaming Layer', 'MIDI', 'Zensical'],
    types: ['ai-ml', 'hackathon'],
    thumbnailUrl: '/images/projects/bioradio.webp',
    screenshots: ['/images/projects/screenshots/bioradio.webp'],
    docsUrl: 'https://ajbarea.github.io/bioradio-music/',
    githubUrl: 'https://github.com/ajbarea/bioradio-music'
  },
  {
    id: 'myo-lever',
    title: 'Myo Lever Controller',
    technologies: [
      'Python',
      'Myo armband (EMG/IMU)',
      'Lab Streaming Layer',
      'NumPy',
      'PyTorch',
      'WebSocket',
      'Zensical'
    ],
    types: ['hackathon', 'ai-ml', 'robotics'],
    thumbnailUrl: '/images/projects/myo-lever.webp',
    screenshots: ['/images/projects/screenshots/myo-lever.webp'],
    docsUrl: 'https://ajbarea.github.io/myo-lever/',
    githubUrl: 'https://github.com/ajbarea/myo-lever'
  },
  {
    id: 'blockchain-explorer',
    title: 'Blockchain Explorer',
    technologies: ['JavaScript', 'Node.js', 'Express', 'Sequelize', 'Google OAuth 2.0', 'JWT'],
    types: ['full-stack'],
    thumbnailUrl: '/images/projects/blockchain.webp',
    screenshots: ['/images/projects/screenshots/blockchain.webp'],
    githubUrl: 'https://github.com/ajbarea/blockchain-explorer',
    youtubeUrl: 'https://www.youtube.com/playlist?list=PLmQVFU1FBDdc3XyzoCp5NDFkoY5kzW3bT'
  }
]

export const featuredProjects = projects.filter((p) => p.featured)

export const projectsByType = {
  'ai-ml': projects.filter((p) => p.types.includes('ai-ml')),
  'federated-learning': projects.filter((p) => p.types.includes('federated-learning')),
  'full-stack': projects.filter((p) => p.types.includes('full-stack')),
  robotics: projects.filter((p) => p.types.includes('robotics')),
  hackathon: projects.filter((p) => p.types.includes('hackathon'))
}
