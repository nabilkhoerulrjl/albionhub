// =============================================================================
// AlbionHub — Jenkins Multibranch Pipeline ("Kombinasi Maut": Multibranch + when)
//
// Branch Topology on Single Ubuntu VPS (127.0.0.1:8100-8199):
//   - master                -> Production  (127.0.0.1:8100 -> albionhub.qwerty.ai.id)
//   - feature/development   -> Staging     (127.0.0.1:8101 -> staging.albionhub.qwerty.ai.id)
//   - release/*             -> Release RC  (127.0.0.1:8102 -> release.albionhub.qwerty.ai.id)
//   - feature/<nama-fitur>  -> Preview     (127.0.0.1:8110-8199 -> <slug>.preview.albionhub.qwerty.ai.id)
// =============================================================================

def sanitizeSlug(String raw) {
    return raw
        .toLowerCase()
        .replaceAll('^feature/', '')
        .replaceAll('^release/', '')
        .replaceAll('[^a-z0-9]+', '-')
        .replaceAll('^-+|-+$', '')
        .take(28)
}

def deterministicPreviewPort(String slug) {
    int hash = Math.abs(slug.hashCode())
    return 8110 + (hash % 90) // 8110..8199 (90 concurrent feature slots)
}

pipeline {
    agent any

    options {
        buildDiscarder(logRotator(numToKeepStr: '15'))
        disableConcurrentBuilds(abortPrevious: true)
    }

    environment {
        APP_NAME      = 'albionhub'
        IMAGE_REPO    = 'albionhub'
        PREVIEW_MAP   = '/etc/nginx/conf.d/albionhub-previews.map'
        BASE_DOMAIN   = 'albionhub.qwerty.ai.id'
    }

    stages {
        stage('Init Metadata') {
            steps {
                script {
                    env.SHORT_SHA   = sh(script: 'git rev-parse --short HEAD', returnStdout: true).trim()
                    env.BRANCH_SLUG = sanitizeSlug(env.BRANCH_NAME ?: 'unknown')
                    env.IMAGE_TAG   = "${env.IMAGE_REPO}:${env.BRANCH_SLUG}-${env.SHORT_SHA}"
                    echo "Branch: ${env.BRANCH_NAME} | Slug: ${env.BRANCH_SLUG} | Image: ${env.IMAGE_TAG}"
                }
            }
        }

        stage('Test & Type-Check') {
            steps {
                sh '''
                    set -e
                    docker run --rm \
                      -v "$WORKSPACE/server:/app/server" \
                      -w /app/server \
                      node:24-alpine \
                      sh -c "npm ci --silent && npm test && npm run build"
                '''
            }
        }

        stage('Build Docker Image') {
            steps {
                sh '''
                    set -e
                    docker build \
                      --label "app=${APP_NAME}" \
                      --label "branch=${BRANCH_NAME}" \
                      --label "commit=${SHORT_SHA}" \
                      -t "${IMAGE_TAG}" \
                      -f Dockerfile .
                '''
            }
        }

        // ---------------------------------------------------------------------
        // 1. PRODUCTION (master)
        // ---------------------------------------------------------------------
        stage('Deploy Production') {
            when {
                branch 'master'
            }
            steps {
                script {
                    env.DEPLOY_ENV       = 'production'
                    env.DEPLOY_CONTAINER = 'albionhub-prod'
                    env.DEPLOY_PORT      = '8100'
                    env.DEPLOY_VOLUME    = 'albionhub_prod_data'
                    env.DEPLOY_URL       = "https://${env.BASE_DOMAIN}"
                }
                sh '''
                    chmod +x deploy/deploy-container.sh
                    ./deploy/deploy-container.sh \
                      --image "${IMAGE_TAG}" \
                      --name "${DEPLOY_CONTAINER}" \
                      --port "${DEPLOY_PORT}" \
                      --volume "${DEPLOY_VOLUME}" \
                      --env "${DEPLOY_ENV}" \
                      --branch "${BRANCH_NAME}"
                '''
            }
        }

        // ---------------------------------------------------------------------
        // 2. RELEASE CANDIDATE (release/*)
        // ---------------------------------------------------------------------
        stage('Deploy Release') {
            when {
                branch pattern: '^release/.+$', comparator: 'REGEXP'
            }
            steps {
                script {
                    env.DEPLOY_ENV       = 'release'
                    env.DEPLOY_CONTAINER = 'albionhub-release'
                    env.DEPLOY_PORT      = '8102'
                    env.DEPLOY_VOLUME    = 'albionhub_release_data'
                    env.DEPLOY_URL       = "https://release.${env.BASE_DOMAIN}"
                }
                sh '''
                    chmod +x deploy/deploy-container.sh
                    ./deploy/deploy-container.sh \
                      --image "${IMAGE_TAG}" \
                      --name "${DEPLOY_CONTAINER}" \
                      --port "${DEPLOY_PORT}" \
                      --volume "${DEPLOY_VOLUME}" \
                      --env "${DEPLOY_ENV}" \
                      --branch "${BRANCH_NAME}"
                '''
            }
        }

        // ---------------------------------------------------------------------
        // 3. STAGING (feature/development)
        // ---------------------------------------------------------------------
        stage('Deploy Staging') {
            when {
                branch 'feature/development'
            }
            steps {
                script {
                    env.DEPLOY_ENV       = 'staging'
                    env.DEPLOY_CONTAINER = 'albionhub-staging'
                    env.DEPLOY_PORT      = '8101'
                    env.DEPLOY_VOLUME    = 'albionhub_staging_data'
                    env.DEPLOY_URL       = "https://staging.${env.BASE_DOMAIN}"
                }
                sh '''
                    chmod +x deploy/deploy-container.sh
                    ./deploy/deploy-container.sh \
                      --image "${IMAGE_TAG}" \
                      --name "${DEPLOY_CONTAINER}" \
                      --port "${DEPLOY_PORT}" \
                      --volume "${DEPLOY_VOLUME}" \
                      --env "${DEPLOY_ENV}" \
                      --branch "${BRANCH_NAME}"
                '''
            }
        }

        // ---------------------------------------------------------------------
        // 4. DYNAMIC FEATURE PREVIEW (feature/<nama-fitur>, excluding development)
        // ---------------------------------------------------------------------
        stage('Deploy Feature Preview') {
            when {
                allOf {
                    branch pattern: '^feature/.+$', comparator: 'REGEXP'
                    not { branch 'feature/development' }
                }
            }
            steps {
                script {
                    def port = deterministicPreviewPort(env.BRANCH_SLUG)
                    env.DEPLOY_ENV       = 'preview'
                    env.DEPLOY_CONTAINER = "albionhub-feat-${env.BRANCH_SLUG}"
                    env.DEPLOY_PORT      = "${port}"
                    env.DEPLOY_VOLUME    = "albionhub_feat_${env.BRANCH_SLUG}_data"
                    env.DEPLOY_URL       = "https://${env.BRANCH_SLUG}.preview.${env.BASE_DOMAIN}"
                }
                sh '''
                    chmod +x deploy/deploy-container.sh
                    ./deploy/deploy-container.sh \
                      --image "${IMAGE_TAG}" \
                      --name "${DEPLOY_CONTAINER}" \
                      --port "${DEPLOY_PORT}" \
                      --volume "${DEPLOY_VOLUME}" \
                      --env "${DEPLOY_ENV}" \
                      --branch "${BRANCH_NAME}" \
                      --preview-slug "${BRANCH_SLUG}" \
                      --preview-map "${PREVIEW_MAP}"
                '''
            }
        }
    }

    post {
        success {
            script {
                if (env.DEPLOY_URL) {
                    echo "========================================================"
                    echo " DEPLOY SUCCESS [${env.DEPLOY_ENV?.toUpperCase()}]"
                    echo " Branch    : ${env.BRANCH_NAME}"
                    echo " Container : ${env.DEPLOY_CONTAINER}"
                    echo " Local Port: 127.0.0.1:${env.DEPLOY_PORT}"
                    echo " URL       : ${env.DEPLOY_URL}"
                    echo "========================================================"
                }
            }
        }
        always {
            sh '''
                docker image prune -f --filter "label=app=${APP_NAME}" || true
            '''
            script {
                // Branch main/master otomatis masuk ke prod, selain itu ke stg-dev
                def isProd = (env.BRANCH_NAME == 'main' || env.BRANCH_NAME == 'master')
                def credId = isProd ? 'discord-webhook-prod' : 'discord-webhook-stg-dev'
                def envLabel = isProd ? 'PRODUCTION' : 'STAGING / DEV'

                withCredentials([string(credentialsId: credId, variable: 'DISCORD_WEBHOOK')]) {
                    discordSend(
                        title: "${env.JOB_NAME} #${env.BUILD_NUMBER}",
                        description: "**Branch:** `${env.BRANCH_NAME ?: 'default'}`\n**Env:** ${envLabel}\n**Status:** ${currentBuild.currentResult}",
                        footer: "Teras Tangkas CI/CD",
                        link: env.BUILD_URL,
                        result: currentBuild.currentResult,
                        webhookURL: env.DISCORD_WEBHOOK
                    )
                }
            }
        }
    }
}
