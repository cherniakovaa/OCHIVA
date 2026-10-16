import { type ChangeEvent, type FormEvent, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'

type StepId =
  | 'identity'
  | 'photo'
  | 'about'
  | 'purposes'
  | 'teamType'
  | 'teamSize'
  | 'workspaceName'
  | 'workspaceType'
  | 'workspaceDescription'

type Answers = {
  firstName: string
  lastName: string
  photo: File | null
  about: string
  purposes: string[]
  teamType: string
  teamSize: string
  workspaceName: string
  workspaceType: string
  workspaceDescription: string
}

type Step = {
  id: StepId
  section: string
  question: string
  help: string
}

const steps: Step[] = [
  {
    id: 'identity',
    section: 'TWOJE DANE',
    question: 'Jak masz na imię i nazwisko?',
    help: 'Podaj dane, których będziemy używać w Twoim profilu.',
  },
  {
    id: 'photo',
    section: 'PROFIL',
    question: 'Czy chcesz dodać zdjęcie profilowe?',
    help: 'Zdjęcie pomoże zespołowi łatwiej Cię rozpoznać.',
  },
  {
    id: 'about',
    section: 'PROFIL',
    question: 'Chcesz napisać kilka słów o sobie?',
    help: 'Możesz krótko opisać swoją rolę lub zainteresowania.',
  },
  {
    id: 'purposes',
    section: 'TWOJE CELE',
    question: 'Do czego chcesz używać OCHIVA?',
    help: 'Wybierz wszystkie odpowiedzi, które pasują.',
  },
  {
    id: 'teamType',
    section: 'TWÓJ ZESPÓŁ',
    question: 'Jakiego typu zespół reprezentujesz?',
    help: 'Pomoże nam to lepiej dopasować przestrzeń do Twojej pracy.',
  },
  {
    id: 'teamSize',
    section: 'TWÓJ ZESPÓŁ',
    question: 'Ile osób zwykle pracuje w Twoim zespole?',
    help: 'Wybierz przybliżoną wielkość zespołu.',
  },
  {
    id: 'workspaceName',
    section: 'PRZESTRZEŃ ROBOCZA',
    question: 'Jak chcesz nazwać swoją przestrzeń roboczą?',
    help: 'Możesz na przykład wpisać „OCHIVA Team”.',
  },
  {
    id: 'workspaceType',
    section: 'PRZESTRZEŃ ROBOCZA',
    question: 'Jaki jest typ tej przestrzeni?',
    help: 'Wybierz typ, który najlepiej opisuje tę przestrzeń.',
  },
  {
    id: 'workspaceDescription',
    section: 'PRZESTRZEŃ ROBOCZA',
    question: 'Czy chcesz dodać krótki opis przestrzeni?',
    help: 'Ten opis możesz uzupełnić także później.',
  },
]

const purposes = [
  'Zarządzanie projektami',
  'Zarządzanie zadaniami',
  'Praca zespołowa',
  'Testowanie i zgłaszanie błędów',
  'Komunikacja zespołu',
  'Organizacja spotkań',
  'Projekty studenckie',
  'Inne',
]

const teamTypes = [
  'Firma',
  'Startup',
  'Zespół projektowy',
  'Zespół studencki',
  'Freelancer',
  'Inne',
]

const teamSizes = ['1', '2–5', '6–10', '11–25', '26+']
const workspaceTypes = ['Firma', 'Startup', 'Zespół', 'Projekt studencki', 'Inne']

const initialAnswers: Answers = {
  firstName: '',
  lastName: '',
  photo: null,
  about: '',
  purposes: [],
  teamType: '',
  teamSize: '',
  workspaceName: '',
  workspaceType: '',
  workspaceDescription: '',
}

export default function OnboardingPage() {
  const navigate = useNavigate()
  const [answers, setAnswers] = useState<Answers>(initialAnswers)
  const [stepIndex, setStepIndex] = useState(0)
  const [photoPreview, setPhotoPreview] = useState('')
  const [isFinished, setIsFinished] = useState(false)

  const currentStep = steps[stepIndex]
  const answered = hasAnswer(currentStep.id, answers)
  const isRequired = currentStep.id === 'identity' || currentStep.id === 'workspaceName'
  const isLastStep = stepIndex === steps.length - 1
  const progress = ((stepIndex + 1) / steps.length) * 100
  const actionLabel = isLastStep
    ? answered ? 'Gotowe' : 'Pomiń'
    : isRequired || answered ? 'Dalej' : 'Pomiń'
  const canContinue = !isRequired || answered

  useEffect(() => {
    if (!answers.photo) {
      setPhotoPreview('')
      return
    }

    const previewUrl = URL.createObjectURL(answers.photo)
    setPhotoPreview(previewUrl)
    return () => URL.revokeObjectURL(previewUrl)
  }, [answers.photo])

  function updateAnswer<Key extends keyof Answers>(key: Key, value: Answers[Key]) {
    setAnswers((current) => ({ ...current, [key]: value }))
  }

  function togglePurpose(purpose: string) {
    setAnswers((current) => ({
      ...current,
      purposes: current.purposes.includes(purpose)
        ? current.purposes.filter((item) => item !== purpose)
        : [...current.purposes, purpose],
    }))
  }

  function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    updateAnswer('photo', event.currentTarget.files?.[0] ?? null)
  }

  function handleContinue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canContinue) return

    if (isLastStep) {
      setIsFinished(true)
      return
    }

    setStepIndex((current) => current + 1)
  }

  function handleBack() {
    if (stepIndex === 0) {
      navigate('/register')
      return
    }

    setStepIndex((current) => current - 1)
  }

  return (
    <main className="auth-page onboarding-page">
      <div className="auth-page-top">
        <Link className="brand" to="/" aria-label="OCHIVA — strona główna">
          <img className="brand-image" src={ochivaLogo} alt="OCHIVA" />
        </Link>
      </div>

      {isFinished ? (
        <section className="auth-card onboarding-card onboarding-complete" aria-labelledby="onboarding-done-title">
          <span className="onboarding-check" aria-hidden="true">✓</span>
          <span className="eyebrow">KONFIGURACJA KONTA</span>
          <h1 id="onboarding-done-title">Wszystko gotowe!</h1>
          <p className="auth-intro">
            Twoja przestrzeń „{answers.workspaceName.trim()}” jest przygotowana do pracy.
          </p>
          <button className="button button-primary onboarding-home" onClick={() => navigate('/')}>
            Wróć na stronę główną
          </button>
        </section>
      ) : (
        <section className="auth-card onboarding-card" aria-labelledby="onboarding-question">
          <div className="onboarding-progress-labels">
            <span className="eyebrow">KONFIGURACJA KONTA</span>
            <span className="onboarding-step-count">{stepIndex + 1} / {steps.length}</span>
          </div>
          <div
            className="onboarding-progress"
            role="progressbar"
            aria-label="Postęp konfiguracji konta"
            aria-valuemin={1}
            aria-valuemax={steps.length}
            aria-valuenow={stepIndex + 1}
          >
            <span style={{ width: `${progress}%` }} />
          </div>

          <span className="onboarding-section">{currentStep.section}</span>
          <h1 id="onboarding-question">{currentStep.question}</h1>
          <p className="auth-intro">{currentStep.help}</p>

          <form className="auth-form onboarding-form" onSubmit={handleContinue}>
            {currentStep.id === 'identity' && (
              <div className="onboarding-name-fields">
                <div className="onboarding-field">
                  <label htmlFor="profile-first-name">Imię</label>
                  <input
                    id="profile-first-name"
                    autoComplete="given-name"
                    value={answers.firstName}
                    onChange={(event) => updateAnswer('firstName', event.currentTarget.value)}
                    placeholder="Wpisz imię"
                    required
                  />
                </div>
                <div className="onboarding-field">
                  <label htmlFor="profile-last-name">Nazwisko</label>
                  <input
                    id="profile-last-name"
                    autoComplete="family-name"
                    value={answers.lastName}
                    onChange={(event) => updateAnswer('lastName', event.currentTarget.value)}
                    placeholder="Wpisz nazwisko"
                    required
                  />
                </div>
              </div>
            )}

            {currentStep.id === 'photo' && (
              <div className="onboarding-photo-field">
                {photoPreview ? (
                  <img className="onboarding-avatar-preview" src={photoPreview} alt="Podgląd zdjęcia profilowego" />
                ) : (
                  <span className="onboarding-avatar-placeholder" aria-hidden="true">O</span>
                )}
                <label className="button button-outline onboarding-upload">
                  Wybierz zdjęcie
                  <input type="file" accept="image/*" onChange={handlePhotoChange} />
                </label>
                {answers.photo && (
                  <button className="onboarding-clear-photo" type="button" onClick={() => updateAnswer('photo', null)}>
                    Usuń zdjęcie
                  </button>
                )}
              </div>
            )}

            {currentStep.id === 'about' && (
              <div className="onboarding-field">
                <label htmlFor="profile-about">O mnie</label>
                <textarea
                  id="profile-about"
                  rows={5}
                  maxLength={300}
                  value={answers.about}
                  onChange={(event) => updateAnswer('about', event.currentTarget.value)}
                  placeholder="Napisz kilka słów o sobie..."
                />
                <span className="onboarding-character-count">{answers.about.length} / 300</span>
              </div>
            )}

            {currentStep.id === 'purposes' && (
              <div className="onboarding-options onboarding-options-multiple">
                {purposes.map((purpose) => (
                  <button
                    className={`onboarding-option${answers.purposes.includes(purpose) ? ' is-selected' : ''}`}
                    key={purpose}
                    type="button"
                    aria-pressed={answers.purposes.includes(purpose)}
                    onClick={() => togglePurpose(purpose)}
                  >
                    <span className="onboarding-option-mark" aria-hidden="true">
                      {answers.purposes.includes(purpose) ? '✓' : '+'}
                    </span>
                    {purpose}
                  </button>
                ))}
              </div>
            )}

            {currentStep.id === 'teamType' && (
              <div className="onboarding-options">
                {teamTypes.map((teamType) => (
                  <ChoiceButton
                    key={teamType}
                    label={teamType}
                    selected={answers.teamType === teamType}
                    onClick={() => updateAnswer('teamType', teamType)}
                  />
                ))}
              </div>
            )}

            {currentStep.id === 'teamSize' && (
              <div className="onboarding-options onboarding-options-compact">
                {teamSizes.map((teamSize) => (
                  <ChoiceButton
                    key={teamSize}
                    label={teamSize}
                    selected={answers.teamSize === teamSize}
                    onClick={() => updateAnswer('teamSize', teamSize)}
                  />
                ))}
              </div>
            )}

            {currentStep.id === 'workspaceName' && (
              <div className="onboarding-field">
                <label htmlFor="workspace-name">Nazwa przestrzeni</label>
                <input
                  id="workspace-name"
                  value={answers.workspaceName}
                  onChange={(event) => updateAnswer('workspaceName', event.currentTarget.value)}
                  placeholder="Na przykład OCHIVA Team"
                  required
                />
              </div>
            )}

            {currentStep.id === 'workspaceType' && (
              <div className="onboarding-options">
                {workspaceTypes.map((workspaceType) => (
                  <ChoiceButton
                    key={workspaceType}
                    label={workspaceType}
                    selected={answers.workspaceType === workspaceType}
                    onClick={() => updateAnswer('workspaceType', workspaceType)}
                  />
                ))}
              </div>
            )}

            {currentStep.id === 'workspaceDescription' && (
              <div className="onboarding-field">
                <label htmlFor="workspace-description">Opis</label>
                <textarea
                  id="workspace-description"
                  rows={4}
                  maxLength={300}
                  value={answers.workspaceDescription}
                  onChange={(event) => updateAnswer('workspaceDescription', event.currentTarget.value)}
                  placeholder="Krótko opisz, do czego będzie służyć przestrzeń..."
                />
                <span className="onboarding-character-count">{answers.workspaceDescription.length} / 300</span>
              </div>
            )}

            <div className="onboarding-actions">
              <button className="button button-outline onboarding-back" type="button" onClick={handleBack}>
                Wstecz
              </button>
              <button className="button button-primary onboarding-next" type="submit" disabled={!canContinue}>
                {actionLabel}
              </button>
            </div>
          </form>
        </section>
      )}
    </main>
  )
}

function ChoiceButton({ label, selected, onClick }: { label: string; selected: boolean; onClick: () => void }) {
  return (
    <button
      className={`onboarding-option${selected ? ' is-selected' : ''}`}
      type="button"
      aria-pressed={selected}
      onClick={onClick}
    >
      <span className="onboarding-option-mark" aria-hidden="true">{selected ? '✓' : '+'}</span>
      {label}
    </button>
  )
}

function hasAnswer(stepId: StepId, answers: Answers) {
  switch (stepId) {
    case 'identity':
      return Boolean(answers.firstName.trim() && answers.lastName.trim())
    case 'photo':
      return Boolean(answers.photo)
    case 'about':
      return Boolean(answers.about.trim())
    case 'purposes':
      return answers.purposes.length > 0
    case 'teamType':
      return Boolean(answers.teamType)
    case 'teamSize':
      return Boolean(answers.teamSize)
    case 'workspaceName':
      return Boolean(answers.workspaceName.trim())
    case 'workspaceType':
      return Boolean(answers.workspaceType)
    case 'workspaceDescription':
      return Boolean(answers.workspaceDescription.trim())
  }
}
