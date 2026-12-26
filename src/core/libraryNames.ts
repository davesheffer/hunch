/** What people call a library, tool or service, and the names it goes by in code and config.
 *
 *  "We rejected Prisma" is written once; bringing Prisma back looks like `@prisma/client`, a
 *  `schema.prisma` file or `npx prisma`. Each line below is `what people write: other names`.
 *  The name itself always counts too, in any language, so a line is only needed when the other
 *  names can't be guessed. An unlisted library still works by its own name.
 *
 *  Prefixes: `image:` container image, `action:` CI action, `tf:` Terraform provider, resource
 *  type or module, `kind:` Kubernetes resource, `cmd:` command, `file:` config file that is the
 *  tool's own. No prefix: a package or namespace. A trailing `*` stands for the rest of a name.
 *
 *  A leading `~` marks names that are mostly mentioned in passing ("a React context", "a new pg
 *  client per request"): they count only when the rejected option is that thing and nothing else. */

const TABLE = `
node-cron, cron package: cron
hotjar: @hotjar/browser static.hotjar.com
google analytics, ga4: react-ga react-ga4 ga-4-react vue-gtag @next/third-parties/google googletagmanager.com google-analytics.com
redux, redux toolkit, rtk: @reduxjs/toolkit react-redux redux-toolkit redux-saga redux-thunk
mobx: mobx-react mobx-react-lite mobx-state-tree
zustand
jotai
recoil
xstate: @xstate/react
moment, moment.js, momentjs: moment-timezone moment/moment
dayjs, day.js
luxon
date-fns: date-fns-tz
axios: axios-retry
got
ky
superagent
node-fetch: node-fetch-native
undici
prisma: @prisma/client @prisma/* file:schema.prisma prisma/prisma
drizzle, drizzle orm: drizzle-orm drizzle-kit
typeorm: @nestjs/typeorm
sequelize: sequelize-typescript @nestjs/sequelize
mikro-orm, mikroorm: @mikro-orm/*
knex: knex-*
kysely
objection, objection.js
mongoose: @nestjs/mongoose
mongodb, mongo: mongodb mongoose pymongo motor mongoengine beanie go.mongodb.org/mongo-driver org.mongodb com.mongodb mongo-driver mongodb/mongodb spring-boot-starter-data-mongodb org.springframework.data.mongodb mongodb.driver mongoid mongodb-driver image:mongo image:mongodb image:mongodb-community-server tf:mongodbatlas tf:aws_docdb* kind:mongodbcommunity cmd:mongod cmd:mongosh
redis: ioredis @redis/* @upstash/redis connect-redis aioredis hiredis django-redis fakeredis go-redis github.com/redis/go-redis github.com/go-redis/redis github.com/gomodule/redigo predis predis/predis illuminate\\support\\facades\\redis redis.clients io.lettuce org.redisson redisson jedis lettuce-core spring-boot-starter-data-redis org.springframework.data.redis stackexchange.redis redix redis-rs image:redis image:redis-stack image:redis-stack-server image:valkey tf:aws_elasticache* tf:google_redis_instance tf:azurerm_redis_cache cmd:redis-server cmd:redis-cli
memcached, memcache: memjs pymemcache pylibmc python-memcached github.com/bradfitz/gomemcache net.spy dalli image:memcached
valkey: iovalkey image:valkey
~postgres, postgresql, pg: pg-promise pg-boss psycopg2 psycopg2-binary psycopg asyncpg github.com/lib/pq github.com/jackc/pgx npgsql org.postgresql image:postgres image:postgresql
mysql, mariadb: mysql2 pymysql mysqlclient mysql-connector-python mysqldb aiomysql asyncmy github.com/go-sql-driver/mysql com.mysql mysql-connector-java mysql-connector-j org.mariadb mysql.data mysqlconnector mysql_async trilogy myxql image:mysql image:mariadb image:mysql-server image:percona tf:mysql tf:mariadb cmd:mysqld
sqlite, sqlite3: better-sqlite3 sqlite3 aiosqlite github.com/mattn/go-sqlite3 modernc.org/sqlite org.xerial rusqlite sql.js microsoft.data.sqlite system.data.sqlite node:sqlite bun:sqlite sqflite exqlite ecto_sqlite3
cassandra, scylla, scylladb: cassandra-driver scylla-driver github.com/gocql/gocql com.datastax image:cassandra image:scylla
dynamodb, dynamo: @aws-sdk/client-dynamodb @aws-sdk/lib-dynamodb dynamodb-toolbox dynamoose electrodb pynamodb com.amazonaws.services.dynamodbv2 software.amazon.awssdk.services.dynamodb github.com/aws/aws-sdk-go-v2/service/dynamodb aws-sdk-dynamodb awssdk.dynamodbv2 tf:aws_dynamodb* image:dynamodb-local aws-cdk-lib/aws-dynamodb
firebase, firestore: firebase-admin firebase_admin @firebase/* firebase-functions google-cloud-firestore tf:google_firestore* tf:google_firebase* file:firebase.json cmd:firebase
supabase: @supabase/*
elasticsearch, elastic search, elastic, elk: @elastic/elasticsearch elasticsearch elasticsearch-dsl elasticsearch_dsl github.com/elastic/go-elasticsearch github.com/olivere/elastic co.elastic org.elasticsearch spring-boot-starter-data-elasticsearch org.springframework.data.elasticsearch elastic.clients.elasticsearch searchkick image:elasticsearch image:logstash image:kibana tf:aws_elasticsearch* tf:elasticstack
opensearch: @opensearch-project/opensearch opensearch-py opensearchpy org.opensearch image:opensearch tf:aws_opensearch*
algolia: algoliasearch @algolia/*
meilisearch, meili: image:meilisearch
typesense: image:typesense
solr: pysolr org.apache.solr image:solr
clickhouse: @clickhouse/client clickhouse-driver clickhouse-connect clickhouse_connect clickhouse_driver github.com/clickhouse/clickhouse-go image:clickhouse-server image:clickhouse
influxdb, influx: @influxdata/influxdb-client influxdb-client influxdb_client image:influxdb
neo4j: neo4j-driver github.com/neo4j/neo4j-go-driver image:neo4j
kafka: kafkajs node-rdkafka @confluentinc/kafka-javascript kafka-python aiokafka confluent-kafka confluent_kafka faust github.com/segmentio/kafka-go github.com/ibm/sarama github.com/shopify/sarama github.com/confluentinc/confluent-kafka-go github.com/twmb/franz-go org.apache.kafka org.springframework.kafka spring-kafka confluent.kafka rdkafka ruby-kafka karafka brod broadway_kafka image:kafka image:cp-kafka image:cp-server image:zookeeper image:cp-zookeeper image:redpanda image:strimzi* tf:aws_msk* tf:confluent kind:kafka kind:kafkatopic
rabbitmq, rabbit mq, amqp: amqplib amqp-connection-manager amqp pika aio-pika aio_pika github.com/rabbitmq/amqp091-go github.com/streadway/amqp php-amqplib/php-amqplib com.rabbitmq spring-boot-starter-amqp org.springframework.amqp rabbitmq.client masstransit.rabbitmq bunny lapin broadway_rabbitmq image:rabbitmq tf:rabbitmq tf:aws_mq* kind:rabbitmqcluster
nats: github.com/nats-io/nats.go nats-py io.nats async-nats image:nats
zeromq, zmq, 0mq: pyzmq zmq
pulsar: pulsar-client org.apache.pulsar image:pulsar
sqs, amazon sqs, aws sqs: @aws-sdk/client-sqs sqs-consumer github.com/aws/aws-sdk-go-v2/service/sqs software.amazon.awssdk.services.sqs com.amazonaws.services.sqs aws-cdk-lib/aws-sqs aws-sdk-sqs awssdk.sqs shoryuken tf:aws_sqs*
secrets manager, aws secrets manager: @aws-sdk/client-secrets-manager tf:aws_secretsmanager* aws-cdk-lib/aws-secretsmanager software.amazon.awssdk.services.secretsmanager github.com/aws/aws-sdk-go-v2/service/secretsmanager awssdk.secretsmanager
parameter store, ssm parameter store: @aws-sdk/client-ssm tf:aws_ssm_parameter github.com/aws/aws-sdk-go-v2/service/ssm
eventbridge, event bridge: @aws-sdk/client-eventbridge tf:aws_cloudwatch_event* aws-cdk-lib/aws-events
step functions, aws step functions: @aws-sdk/client-sfn tf:aws_sfn* aws-cdk-lib/aws-stepfunctions
kinesis: @aws-sdk/client-kinesis tf:aws_kinesis* github.com/aws/aws-sdk-go-v2/service/kinesis amazon-kinesis-client
cloudwatch: @aws-sdk/client-cloudwatch @aws-sdk/client-cloudwatch-logs tf:aws_cloudwatch_log* tf:aws_cloudwatch_metric* winston-cloudwatch watchtower
api gateway, aws api gateway: tf:aws_api_gateway* tf:aws_apigatewayv2* aws-cdk-lib/aws-apigateway
elastic beanstalk, beanstalk: tf:aws_elastic_beanstalk*
app runner: tf:aws_apprunner*
nat gateway, nat gateways: tf:aws_nat_gateway
cloudfront: tf:aws_cloudfront* @aws-sdk/client-cloudfront aws-cdk-lib/aws-cloudfront
cloud run, google cloud run: tf:google_cloud_run* action:google-github-actions/deploy-cloudrun
gcs, google cloud storage: @google-cloud/storage google-cloud-storage google.cloud.storage cloud.google.com/go/storage tf:google_storage*
service bus, azure service bus: @azure/service-bus azure-servicebus azure.messaging.servicebus tf:azurerm_servicebus*
event hub, event hubs: @azure/event-hubs azure-eventhub azure.messaging.eventhubs tf:azurerm_eventhub*
key vault, azure key vault: @azure/keyvault-secrets azure-keyvault-secrets azure.security.keyvault* tf:azurerm_key_vault*
font awesome, fontawesome: @fortawesome/* font-awesome fontawesome
unleash: unleash-client @unleash/* github.com/unleash/unleash-client-go tf:unleash
sns: @aws-sdk/client-sns github.com/aws/aws-sdk-go-v2/service/sns aws-cdk-lib/aws-sns tf:aws_sns*
pubsub, pub/sub, google pubsub: @google-cloud/pubsub google-cloud-pubsub google.cloud.pubsub google.cloud.pubsub_v1 cloud.google.com/go/pubsub tf:google_pubsub*
bullmq, bull: bull bullmq @nestjs/bull @nestjs/bullmq @bull-board/*
agenda: @hokify/agenda
bee-queue
celery: celery flower django-celery-beat django_celery_beat django-celery-results kombu cmd:celery
rq, python-rq: rq django-rq django_rq
dramatiq: django-dramatiq
huey
arq
airflow: apache-airflow apache-airflow-* image:airflow cmd:airflow
prefect: image:prefect
dagster: dagster-*
luigi
apscheduler
temporal: @temporalio/* temporalio go.temporal.io/sdk io.temporal image:temporal image:auto-setup
sidekiq: sidekiq-*
resque
delayed_job, delayed job: delayed_job_active_record
quartz: org.quartz quartz.net quartz-scheduler spring-boot-starter-quartz
hangfire: hangfire.core
oban
graphql: @apollo/server @apollo/client @apollo/* apollo-server apollo-server-* apollo-client graphql-yoga graphql-request urql @urql/* graphql-tag graphql-http express-graphql @nestjs/graphql type-graphql @graphql-tools/* mercurius graphene graphene-django graphene_django strawberry strawberry-graphql ariadne github.com/99designs/gqlgen github.com/graphql-go/graphql github.com/graph-gophers/graphql-go webonyx/graphql-php nuwave/lighthouse com.graphql-java graphql.schema org.springframework.graphql spring-boot-starter-graphql hotchocolate hotchocolate.* graphql-ruby async-graphql juniper absinthe image:graphql-engine
apollo: @apollo/* apollo-server apollo-server-* apollo-client
hasura: image:graphql-engine
relay: react-relay relay-runtime relay-compiler
protobuf, protocol buffers: file:*.proto google.golang.org/protobuf protobufjs @bufbuild/* google.protobuf com.google.protobuf
grpc: file:*.proto @grpc/grpc-js @grpc/proto-loader grpc-web nice-grpc grpcio grpcio-tools grpclib google.golang.org/grpc io.grpc grpc/grpc grpc.net.client grpc.aspnetcore grpc.core tonic connectrpc.com/connect
trpc: @trpc/*
soap: node-soap zeep suds
websocket, websockets, web sockets: ws socket.io socket.io-client github.com/gorilla/websocket nhooyr.io/websocket github.com/coder/websocket socketio python-socketio flask-socketio flask_socketio django-channels @nestjs/websockets @fastify/websocket org.springframework.web.socket org.java_websocket spring-boot-starter-websocket cboden/ratchet
qemu: docker/setup-qemu-action
socket.io, socketio: socket.io socket.io-client python-socketio flask-socketio flask_socketio
signalr: @microsoft/signalr microsoft.aspnetcore.signalr
onesignal: @onesignal/* react-onesignal onesignal-node onesignal-expo-plugin react-native-onesignal
pusher: pusher-js pusher/pusher-php-server
styled-components, styled components
emotion: @emotion/*
css-in-js, css in js: styled-components @emotion/* styled-jsx @stitches/react @linaria/core @linaria/react goober jss react-jss @vanilla-extract/css
tailwind, tailwindcss, tailwind css: @tailwindcss/* tailwind-merge tailwindcss-* file:tailwind.config.js file:tailwind.config.ts file:tailwind.config.cjs file:tailwind.config.mjs
bootstrap: react-bootstrap reactstrap bootstrap-vue twbs/bootstrap ngx-bootstrap @ng-bootstrap/ng-bootstrap
material ui, material-ui, mui: @mui/* @material-ui/*
chakra, chakra ui, chakra-ui: @chakra-ui/*
ant design, antd: @ant-design/*
shadcn: file:components.json cmd:shadcn
radix, radix ui: @radix-ui/* radix-ui
sass, scss: node-sass sass-loader sass-embedded file:*.scss file:*.sass
less: less-loader
jquery, jquery ui: jquery-ui @types/jquery
backbone: marionette
angular: @angular/* file:angular.json
angularjs
vue, vue.js, vuejs: @vue/* vuex pinia vue-router nuxt vue-* @vitejs/plugin-vue
nuxt: @nuxt/*
svelte, sveltekit: @sveltejs/*
solid, solidjs, solid.js: solid-js @solidjs/*
preact: @preact/*
~react, react.js, reactjs: react-dom @types/react @vitejs/plugin-react
react query, react-query, tanstack query: @tanstack/react-query
swr
next, next.js, nextjs: next eslint-config-next file:next.config.js file:next.config.ts file:next.config.mjs
remix: @remix-run/*
gatsby: gatsby-*
astro: @astrojs/*
htmx: htmx.org django-htmx
alpine.js, alpinejs: alpinejs
stimulus: @hotwired/stimulus
turbo streams, hotwire: @hotwired/* turbo-rails
~express, express.js, expressjs
fastify: @fastify/* fastify-plugin
koa: @koa/router koa-*
hapi: @hapi/*
nestjs, nest, nest.js: @nestjs/*
hono: @hono/*
flask: flask-* 
~django: djangorestframework django-*
django rest framework, drf: djangorestframework rest_framework
fastapi: fastapi-*
tornado
sanic
aiohttp
requests: types-requests requests-toolbelt requests-oauthlib
httpx: httpx-*
urllib3
~rails, ruby on rails
sinatra
laravel: laravel/* illuminate/* illuminate
symfony: symfony/framework-bundle
eloquent: illuminate/database illuminate\\database\\eloquent laravel/framework
doctrine, doctrine orm: doctrine/* symfony/orm-pack
guzzle: guzzlehttp/guzzle guzzlehttp guzzlehttp/*
twig: twig/* symfony/twig-bundle
blade: illuminate/view eftec/bladeone jenssegers/blade illuminate\\support\\facades\\blade
smarty: smarty/smarty
monolog: monolog/monolog symfony/monolog-bundle
carbon: nesbot/carbon
phpunit: phpunit/phpunit
pest: pestphp/* 
wordpress: image:wordpress johnpbloch/wordpress
swoole: openswoole/* hyperf/*
livewire: livewire/livewire
~spring, spring boot, springboot: org.springframework org.springframework.boot spring-boot-starter spring-boot-starter-*
hibernate, jpa: org.hibernate hibernate-core hibernate-* jakarta.persistence javax.persistence spring-boot-starter-data-jpa org.springframework.data.jpa
mybatis: org.apache.ibatis org.mybatis mybatis-*
jooq: org.jooq
lombok: org.projectlombok
guava: com.google.common com.google.guava
gson: com.google.gson com.google.code.gson
jackson: com.fasterxml.jackson* jackson-*
log4j, log4j2: org.apache.logging.log4j org.apache.log4j log4j-* spring-boot-starter-log4j2
logback: ch.qos.logback logback-*
slf4j: org.slf4j slf4j-*
java.util.logging, jul: java.util.logging
testng: org.testng
mockito: org.mockito mockito-*
powermock: org.powermock
hamcrest: org.hamcrest
assertj: org.assertj assertj-*
junit 4, junit4: org.junit.test org.junit.before org.junit.after org.junit.assert org.junit.runner junit:junit
reactfx: org.reactfx
rxjava: io.reactivex* 
rxjs: redux-observable
webflux, project reactor, reactor: spring-boot-starter-webflux org.springframework.web.reactive reactor.core io.projectreactor
vert.x, vertx: io.vertx
micronaut: io.micronaut
quarkus: io.quarkus quarkus-*
dagger: com.google.dagger dagger.hilt
hilt: dagger.hilt com.google.dagger.hilt
koin: org.koin io.insert-koin
retrofit: com.squareup.retrofit2 retrofit2
okhttp: com.squareup.okhttp3 okhttp3
entity framework, ef core, efcore, entity framework core: microsoft.entityframeworkcore microsoft.entityframeworkcore.* npgsql.entityframeworkcore.postgresql entityframework
dapper
nhibernate: fluentnhibernate
automapper: automapper.extensions.microsoft.dependencyinjection
mediatr: mediatr.*
newtonsoft, newtonsoft.json, json.net: newtonsoft.json
serilog: serilog.*
nlog: nlog.*
autofac: autofac.*
xunit: xunit.*
nunit: nunit3testadapter nunit.*
mstest: mstest.testframework microsoft.visualstudio.testtools.unittesting
moq
activerecord, active record: active_record
sequel
devise: devise-*
rspec: rspec-rails rspec-core rspec-*
minitest
capistrano: capistrano-*
puma
unicorn
sqlalchemy: flask-sqlalchemy flask_sqlalchemy sqlmodel alembic
sqlmodel
django orm: django.db.models
peewee
tortoise, tortoise-orm: tortoise-orm
pony, ponyorm
psycopg2, psycopg: psycopg2-binary psycopg-pool psycopg_pool
asyncpg
pandas: pandas-* geopandas
polars
numpy
scipy
dask: dask-*
spark, pyspark, apache spark: pyspark org.apache.spark image:spark tf:databricks tf:aws_emr* tf:google_dataproc*
pydantic: pydantic-settings pydantic_settings pydantic-core
marshmallow: marshmallow-* flask-marshmallow
attrs: attr
pytest: pytest-*
~unittest
nose, nose2: nose2
tox: file:tox.ini cmd:tox
nox: file:noxfile.py cmd:nox
black: cmd:black action:psf/black
ruff: cmd:ruff action:astral-sh/ruff-action file:ruff.toml ruff-pre-commit
flake8: flake8-* cmd:flake8 file:.flake8
pylint: pylint-* cmd:pylint file:.pylintrc
isort: cmd:isort
mypy: mypy-* cmd:mypy file:mypy.ini
pyright: basedpyright cmd:pyright file:pyrightconfig.json
poetry: poetry-core poetry.core.masonry.api cmd:poetry action:snok/install-poetry
pipenv: cmd:pipenv file:pipfile
conda, anaconda, miniconda: cmd:conda cmd:mamba file:environment.yml action:conda-incubator/setup-miniconda image:miniconda3 image:anaconda3
uv: cmd:uv action:astral-sh/setup-uv image:uv
pip-tools: cmd:pip-compile
beautifulsoup, beautiful soup, bs4: beautifulsoup4 bs4
scrapy: scrapy-*
selenium: selenium-webdriver org.openqa.selenium github.com/tebeka/selenium php-webdriver/webdriver selenium.webdriver image:standalone-chrome image:standalone-firefox image:selenium
puppeteer: puppeteer-core pyppeteer puppeteer-extra puppeteersharp github.com/chromedp/chromedp
playwright: @playwright/test playwright-core microsoft.playwright image:playwright com.microsoft.playwright pytest-playwright
cypress: @cypress/* cypress-* start-server-and-test image:included file:cypress.config.ts file:cypress.config.js action:cypress-io/github-action cmd:cypress
testcafe
tensorflow, keras: tensorflow-* @tensorflow/*
pytorch, torch: torchvision lightning pytorch-lightning
langchain: langchain-* langchain_* @langchain/* github.com/tmc/langchaingo dev.langchain4j langchain4j
llamaindex, llama index, llama-index: llama-index-* llama_index
openai, openai sdk: @azure/openai github.com/openai/openai-go github.com/sashabaranov/go-openai openai-php/client com.openai
pinecone: @pinecone-database/pinecone pinecone-client tf:pinecone
weaviate: weaviate-client weaviate-ts-client image:weaviate
chroma, chromadb: image:chroma
qdrant: @qdrant/js-client-rest qdrant-client qdrant_client image:qdrant
faiss: faiss-cpu faiss-gpu
gorm: gorm.io/gorm gorm.io/driver github.com/jinzhu/gorm gorm.io/*
ent: entgo.io/ent
sqlx: github.com/jmoiron/sqlx
sqlc: cmd:sqlc file:sqlc.yaml
lib/pq, pq: github.com/lib/pq
squirrel: github.com/masterminds/squirrel
gin: github.com/gin-gonic/gin github.com/gin-contrib
echo: github.com/labstack/echo
fiber: github.com/gofiber/fiber
chi: github.com/go-chi/chi
gorilla mux, gorilla/mux: github.com/gorilla/mux
logrus: github.com/sirupsen/logrus
zap: go.uber.org/zap
zerolog: github.com/rs/zerolog
viper: github.com/spf13/viper
cobra: github.com/spf13/cobra
urfave/cli, urfave: github.com/urfave/cli
testify: github.com/stretchr/testify
ginkgo, gomega: github.com/onsi/ginkgo github.com/onsi/gomega
gomock: github.com/golang/mock go.uber.org/mock
wire: github.com/google/wire
fx, uber fx: go.uber.org/fx go.uber.org/dig
pkg/errors: github.com/pkg/errors
go-kit: github.com/go-kit/kit
resty: github.com/go-resty/resty resty.dev
tokio: tokio-*
async-std, async std
actix, actix-web, actix web: actix-web actix-*
axum: axum-*
rocket: rocket_*
warp
diesel: diesel_* diesel-* cmd:diesel file:diesel.toml
sea-orm, seaorm: sea-orm-*
reqwest: reqwest-*
serde: serde_* 
anyhow
thiserror
clap
lodash, lodash-es, underscore/lodash: lodash.* lodash-* lodash/*
underscore, underscore.js: underscore
ramda
immutable, immutable.js, immutablejs
immer
winston: winston-*
bunyan: bunyan-*
log4js
pino: pino-*
morgan
debug
loguru
structlog
sentry: @sentry/* sentry-sdk sentry_sdk github.com/getsentry/sentry-go sentry/sentry-laravel sentry/sentry io.sentry sentry-rails sentry-ruby tf:sentry action:getsentry/action-release
datadog: dd-trace datadog-* @datadog/* ddtrace gopkg.in/datadog/dd-trace-go.v1 com.datadoghq image:datadog-agent image:agent:datadog tf:datadog kind:datadogagent
new relic, newrelic: github.com/newrelic/go-agent com.newrelic tf:newrelic @newrelic/*
prometheus: prom-client prometheus-client prometheus_client github.com/prometheus/client_golang io.prometheus image:prometheus kind:servicemonitor kube-prometheus-stack
grafana: image:grafana tf:grafana
opentelemetry, otel: @opentelemetry/* opentelemetry-* opentelemetry go.opentelemetry.io/otel io.opentelemetry image:opentelemetry-collector image:opentelemetry-collector-contrib
jaeger: jaeger-client image:all-in-one github.com/uber/jaeger-client-go
splunk: image:splunk splunk-sdk tf:splunk
~webpack: webpack-cli webpack-* html-webpack-plugin ts-loader babel-loader file:webpack.config.js file:webpack.config.ts file:webpack.config.cjs cmd:webpack
rollup: @rollup/* rollup-plugin-* file:rollup.config.js file:rollup.config.mjs file:rollup.config.ts cmd:rollup
parcel: parcel-bundler @parcel/* cmd:parcel file:.parcelrc
esbuild: cmd:esbuild
vite: @vitejs/* vite-* file:vite.config.ts file:vite.config.js cmd:vite
rspack: @rspack/*
turbopack
gulp: gulp-* file:gulpfile.js cmd:gulp
grunt: grunt-* file:gruntfile.js cmd:grunt
babel: @babel/* babel-jest babel-loader file:babel.config.js file:.babelrc
swc: @swc/*
create react app, create-react-app, cra: react-scripts cmd:create-react-app
jest: @jest/* ts-jest babel-jest jest-environment-* @types/jest jest-cli jest-mock file:jest.config.js file:jest.config.ts file:jest.config.cjs file:jest.config.mjs cmd:jest
mocha: @types/mocha cmd:mocha file:.mocharc.json file:.mocharc.yml ts-mocha
chai: @types/chai chai-*
jasmine: jasmine-core karma-jasmine
karma: karma-* file:karma.conf.js
ava
sinon: sinon-chai
vitest: @vitest/* cmd:vitest file:vitest.config.ts
enzyme: enzyme-adapter-*
testing library, testing-library, react testing library: @testing-library/*
storybook: @storybook/* cmd:storybook
eslint: @eslint/* eslint-* @typescript-eslint/* typescript-eslint cmd:eslint file:.eslintrc.json file:.eslintrc.js file:.eslintrc.cjs file:eslint.config.js file:eslint.config.mjs file:.eslintrc
tslint: cmd:tslint file:tslint.json
prettier: prettier-* eslint-config-prettier eslint-plugin-prettier cmd:prettier file:.prettierrc file:.prettierrc.json file:prettier.config.js
biome: @biomejs/biome cmd:biome file:biome.json action:biomejs/setup-biome
standardjs: standard
husky: cmd:husky
lerna: @lerna/* file:lerna.json cmd:lerna
nx: @nx/* @nrwl/* file:nx.json cmd:nx action:nrwl/nx-set-shas
turborepo, turbo: turbo file:turbo.json cmd:turbo
bazel: cmd:bazel cmd:bazelisk file:module.bazel file:workspace.bazel file:build.bazel action:bazel-contrib/setup-bazel action:bazelbuild/setup-bazelisk
yarn, yarn classic, yarn berry: cmd:yarn file:.yarnrc.yml file:.yarnrc packagemanager:yarn
~npm: cmd:npm_install packagemanager:npm
pnpm: cmd:pnpm file:pnpm-workspace.yaml action:pnpm/action-setup packagemanager:pnpm
bun: cmd:bun cmd:bunx image:bun action:oven-sh/setup-bun packagemanager:bun bun:*
deno: image:deno action:denoland/setup-deno file:deno.json cmd:deno
ts-node: ts-node-dev
nodemon
pm2: cmd:pm2 cmd:pm2-runtime file:ecosystem.config.js
supervisor, supervisord: cmd:supervisord file:supervisord.conf
passport, passport.js: passport-* @nestjs/passport
auth0: @auth0/* auth0-python github.com/auth0/go-jwt-middleware tf:auth0 express-oauth2-jwt-bearer
okta: @okta/* tf:okta
clerk: @clerk/*
keycloak: keycloak-js @keycloak/* keycloak-connect python-keycloak org.keycloak image:keycloak tf:keycloak
cognito, aws cognito: amazon-cognito-identity-js aws-amplify @aws-sdk/client-cognito-identity-provider tf:aws_cognito*
nextauth, next-auth, auth.js: next-auth @auth/*
jwt, jwts, json web tokens, json web token: jsonwebtoken jose jwt-decode express-jwt pyjwt python-jose github.com/golang-jwt/jwt github.com/dgrijalva/jwt-go firebase/php-jwt io.jsonwebtoken com.auth0.jwt system.identitymodel.tokens.jwt microsoft.aspnetcore.authentication.jwtbearer @nestjs/jwt lcobucci/jwt tymon/jwt-auth djangorestframework-simplejwt flask-jwt-extended flask_jwt_extended
express-session
cookie-session
bcrypt: bcryptjs py-bcrypt golang.org/x/crypto/bcrypt org.mindrot
yup
joi: @hapi/joi
zod: zod-*
ajv: ajv-*
class-validator: class-transformer
io-ts
formik
react hook form, react-hook-form: @hookform/*
stripe: @stripe/* github.com/stripe/stripe-go stripe/stripe-php com.stripe stripe.net
paypal: @paypal/*
braintree: braintree-web
sendgrid: @sendgrid/* github.com/sendgrid/sendgrid-go sendgrid/sendgrid com.sendgrid
mailgun: mailgun.js mailgun/mailgun-php
nodemailer: @types/nodemailer
twilio: com.twilio twilio/sdk github.com/twilio/twilio-go
launchdarkly, launch darkly: launchdarkly-* @launchdarkly/* ldclient github.com/launchdarkly/go-server-sdk tf:launchdarkly
s3, amazon s3, aws s3: @aws-sdk/client-s3 @aws-sdk/lib-storage multer-s3 s3fs github.com/aws/aws-sdk-go-v2/service/s3 software.amazon.awssdk.services.s3 com.amazonaws.services.s3 league/flysystem-aws-s3-v3 awssdk.s3 aws-sdk-s3 tf:aws_s3_bucket*
minio: github.com/minio/minio-go io.minio image:minio
aws sdk, aws-sdk, boto3, boto: @aws-sdk/* aws-sdk boto3 botocore github.com/aws/aws-sdk-go github.com/aws/aws-sdk-go-v2 software.amazon.awssdk com.amazonaws
lambda, aws lambda, lambdas: @types/aws-lambda aws-lambda aws-cdk-lib/aws-lambda github.com/aws/aws-lambda-go com.amazonaws.services.lambda tf:aws_lambda_function file:serverless.yml file:serverless.yaml
serverless, serverless framework: serverless-* file:serverless.yml file:serverless.yaml file:serverless.ts cmd:serverless cmd:sls action:serverless/github-action
sharp
imagemagick: imagemagick gm wand magick cmd:convert cmd:magick rmagick mini_magick image:imagemagick imagick
wkhtmltopdf: pdfkit cmd:wkhtmltopdf wkhtmltopdf-binary wicked_pdf image:wkhtmltopdf knplabs/knp-snappy
three.js, threejs: three @react-three/*
d3, d3.js: d3-*
chart.js, chartjs: chart.js react-chartjs-2
highcharts: highcharts-*
recharts
leaflet: react-leaflet
electron: electron-* @electron/* electron-builder
tauri: @tauri-apps/* tauri-*
capacitor: @capacitor/*
cordova: cordova-*
react native, react-native: react-native-* @react-native/* expo
flutter
expo: expo-* @expo/*
handlebars: express-handlebars handlebars.java
ejs
pug, jade
mustache: pystache
jinja, jinja2: jinja2
nunjucks
mdx: @mdx-js/*
~docker: cmd:docker file:dockerfile file:docker-compose.yml file:compose.yaml
php_codesniffer, php codesniffer, phpcs, phpcbf: squizlabs/php_codesniffer cmd:phpcs cmd:phpcbf
docker compose, docker-compose, compose: file:docker-compose.yml file:docker-compose.yaml file:compose.yaml file:compose.yml cmd:docker-compose
docker swarm, swarm: cmd:docker_swarm
podman: cmd:podman cmd:buildah
kaniko: image:executor image:kaniko
kubernetes, k8s: kind:deployment kind:statefulset kind:daemonset kind:pod kind:ingress cmd:kubectl tf:kubernetes tf:aws_eks_cluster tf:google_container_cluster tf:azurerm_kubernetes_cluster @kubernetes/client-node
eks: tf:aws_eks* cmd:eksctl terraform-aws-modules/eks tf:eks
ecs, fargate, aws ecs: tf:aws_ecs* aws-cdk-lib/aws-ecs tf:ecs action:aws-actions/amazon-ecs-deploy-task-definition
nomad: tf:nomad cmd:nomad image:nomad
helm: file:chart.yaml cmd:helm tf:helm tf:helm_release action:azure/setup-helm kind:helmrelease
helmfile: cmd:helmfile file:helmfile.yaml
kustomize: file:kustomization.yaml file:kustomization.yml cmd:kustomize kind:kustomization
argo cd, argocd, argo: kind:application:argoproj.io kind:applicationset kind:appproject cmd:argocd image:argocd tf:argocd chart:argo-cd chart:argocd-apps
argo workflows: kind:workflow:argoproj.io kind:cronworkflow kind:workflowtemplate
flux, fluxcd: cmd:flux kind:gitrepository kind:helmrelease kind:kustomization:fluxcd.io tf:flux action:fluxcd/flux2
istio, service mesh: kind:virtualservice kind:destinationrule kind:peerauthentication kind:gateway:istio.io cmd:istioctl image:pilot image:proxyv2 kind:istiooperator
linkerd: cmd:linkerd kind:serviceprofile image:linkerd*
consul: tf:consul tf:consul_* image:consul github.com/hashicorp/consul cmd:consul
vault, hashicorp vault: hvac node-vault github.com/hashicorp/vault org.springframework.vault tf:vault image:vault cmd:vault action:hashicorp/vault-action kind:vaultauth kind:vaultstaticsecret
sealed secrets, sealed-secrets: kind:sealedsecret cmd:kubeseal
external secrets, external-secrets: kind:externalsecret kind:secretstore kind:clustersecretstore
sops: cmd:sops file:.sops.yaml tf:sops
knative: kind:service:knative.dev
keda: kind:scaledobject kind:scaledjob
karpenter: kind:nodepool kind:provisioner
cert-manager, cert manager: kind:certificate kind:issuer kind:clusterissuer
nginx: image:nginx image:nginx-unprivileged file:nginx.conf cmd:nginx
ingress-nginx, nginx ingress, ingress nginx: image:controller:ingress-nginx
traefik: image:traefik kind:ingressroute file:traefik.yml
haproxy: image:haproxy file:haproxy.cfg
caddy: image:caddy file:caddyfile
envoy: image:envoy
kong: image:kong tf:kong kind:kongplugin
apache, apache httpd, httpd: image:httpd file:httpd.conf cmd:apache2ctl
varnish: image:varnish
airbyte
terraform: tf:* cmd:terraform cmd:tofu action:hashicorp/setup-terraform image:terraform file:main.tf
terragrunt: cmd:terragrunt file:terragrunt.hcl
opentofu, tofu: cmd:tofu action:opentofu/setup-opentofu
pulumi: @pulumi/* pulumi-* pulumi_* github.com/pulumi/pulumi com.pulumi file:pulumi.yaml cmd:pulumi action:pulumi/actions
cdk, aws cdk: aws-cdk-lib @aws-cdk/* constructs aws_cdk software.amazon.awscdk file:cdk.json cmd:cdk
cloudformation, cloud formation: action:aws-actions/aws-cloudformation-github-deploy tf:aws_cloudformation_stack
sam, aws sam: cmd:sam file:samconfig.toml action:aws-actions/setup-sam
crossplane: kind:composition kind:compositeresourcedefinition
ansible: cmd:ansible cmd:ansible-playbook file:ansible.cfg image:ansible*
chef: cmd:knife cmd:chef-client file:berksfile
puppet: cmd:puppet file:puppetfile
saltstack, salt: cmd:salt
packer: cmd:packer tf:packer action:hashicorp/setup-packer
vagrant: cmd:vagrant file:vagrantfile
jenkins: file:jenkinsfile image:jenkins
circleci, circle ci: file:.circleci/config.yml image:cimg/*
travis, travis ci: file:.travis.yml
gitlab ci, gitlab-ci, gitlab: file:.gitlab-ci.yml
github actions: file:.github/workflows/*
azure pipelines, azure devops: file:azure-pipelines.yml
bitbucket pipelines: file:bitbucket-pipelines.yml
drone, drone ci: file:.drone.yml image:drone
buildkite: file:.buildkite/pipeline.yml action:buildkite/*
teamcity
tekton: kind:pipeline kind:task:tekton.dev kind:pipelinerun
dependabot: file:.github/dependabot.yml
renovate: file:renovate.json file:.renovaterc action:renovatebot/github-action image:renovate
codecov: codecov/codecov-action @codecov/*
coveralls: coverallsapp/github-action
sonarqube, sonarcloud, sonar: action:sonarsource/* image:sonarqube file:sonar-project.properties tf:sonarcloud
snyk: snyk/actions cmd:snyk file:.snyk
trivy: aquasecurity/trivy-action cmd:trivy image:trivy
super-linter, super linter: github/super-linter super-linter/super-linter
semantic-release, semantic release: @semantic-release/* cycjimmy/semantic-release-action cmd:semantic-release file:.releaserc file:.releaserc.json
changesets: @changesets/* changesets/action
release-please, release please: google-github-actions/release-please-action googleapis/release-please-action
flyway: org.flywaydb flyway-* image:flyway cmd:flyway flyway-core
liquibase: org.liquibase image:liquibase cmd:liquibase liquibase-*
alembic: cmd:alembic file:alembic.ini
goose: github.com/pressly/goose cmd:goose
golang-migrate: github.com/golang-migrate/migrate image:migrate
atlas: ariga.io/atlas cmd:atlas file:atlas.hcl
dbt: dbt-* dbt-core cmd:dbt file:dbt_project.yml
fivetran: tf:fivetran
snowflake: snowflake-sdk snowflake-connector-python snowflake.connector tf:snowflake
bigquery, big query: @google-cloud/bigquery google-cloud-bigquery google.cloud.bigquery cloud.google.com/go/bigquery tf:google_bigquery*
redshift: tf:aws_redshift* redshift_connector redshift-connector
rds: tf:aws_db_instance tf:aws_rds* tf:rds
aurora: tf:aws_rds_cluster tf:aurora*
cloudflare, cloudflare workers: wrangler @cloudflare/* file:wrangler.toml cmd:wrangler tf:cloudflare
vercel: @vercel/* file:vercel.json cmd:vercel tf:vercel
netlify: @netlify/* netlify-cli file:netlify.toml cmd:netlify tf:netlify
heroku: cmd:heroku tf:heroku akhileshns/heroku-deploy
fly.io, fly: file:fly.toml cmd:flyctl superfly/flyctl-actions
gunicorn: cmd:gunicorn
uvicorn: cmd:uvicorn
uwsgi: cmd:uwsgi file:uwsgi.ini
hypercorn: cmd:hypercorn
gevent: gevent-websocket
eventlet
multiprocessing
asyncio
threading
alpine, alpine linux, alpine images, alpine image: image:alpine image:*:*alpine*
debian: image:debian
ubuntu: image:ubuntu
distroless: image:gcr.io/distroless/*
centos: image:centos
make, makefile, makefiles: cmd:make file:makefile
just: cmd:just file:justfile
gradle: cmd:gradle cmd:gradlew file:build.gradle file:build.gradle.kts gradle/actions
maven: cmd:mvn cmd:mvnw file:pom.xml
sbt: file:build.sbt cmd:sbt
cocoapods: file:podfile cmd:pod
carthage: file:cartfile cmd:carthage
alamofire
realm: @realm/* realmswift io.realm
core data, coredata: coredata
rxswift: rxcocoa
swinject
`;

/** A category people reject as a whole ("an ORM"), by the listed names that belong to it. */
const GROUPS: Record<string, string> = {
  "orm, orms, an orm, object relational mapper": "prisma, drizzle, typeorm, sequelize, mikro-orm, objection, sqlalchemy, django orm, peewee, tortoise, gorm, ent, eloquent, doctrine, hibernate, entity framework, activerecord, diesel, sea-orm",
  "message broker, message queue, message bus": "kafka, rabbitmq, nats, sqs, pulsar",
  "state management library, state library, global state library, global store": "redux, mobx, zustand, jotai, recoil",
  "css framework": "tailwind, bootstrap",
  "date library, date libraries": "moment, dayjs, luxon, date-fns",
  "utility library": "lodash, underscore, ramda",
};

export interface NameEntry { names: string[]; also: string[]; inPassing: boolean }

let index: Map<string, NameEntry> | null = null;
let longest = 1;

function build(): Map<string, NameEntry> {
  const map = new Map<string, NameEntry>();
  const put = (name: string, e: NameEntry): void => { map.set(name, e); longest = Math.max(longest, name.split(" ").length); };
  for (const raw of TABLE.split("\n")) {
    if (!raw.trim()) continue;
    const inPassing = raw.startsWith("~");
    const at = raw.indexOf(": ");
    const head = (at < 0 ? raw : raw.slice(0, at)).replace(/^~/, "");
    const also = at < 0 ? [] : raw.slice(at + 2).trim().split(/\s+/).filter(Boolean);
    const names = head.split(",").map((n) => n.trim()).filter(Boolean);
    const entry = { names, also, inPassing };
    for (const n of names) put(n, entry);
  }
  for (const [heads, members] of Object.entries(GROUPS)) {
    const names = heads.split(",").map((n) => n.trim());
    const all = members.split(",").map((m) => m.trim());
    const entry = { names: [], also: all.flatMap((m) => [...(map.get(m)?.names ?? []).filter((n) => !n.includes(" ")), ...(map.get(m)?.also ?? [])]), inPassing: false };
    for (const n of names) put(n, entry);
  }
  return map;
}

/** The entry for a name as written in prose (lower case, single spaces). */
export function libraryNamed(name: string): NameEntry | undefined {
  return (index ??= build()).get(name);
}
/** How many words the longest listed name has. */
export const longestName = (): number => { index ??= build(); return longest; };
